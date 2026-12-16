import "server-only";
import { db } from "@/lib/db";
import { accessBlockedReason } from "@/lib/auth/permissions";
import { getLastAlertScan, getLastAuditPurge, getNotificationSettings, setLastAuditPurge } from "@/lib/settings";
import { purgeExpiredAuditLogs } from "@/lib/audit";
import { runAlertScan } from "@/lib/alerts";
import { familyOf, isEscalation } from "@/lib/notify/families";
import { renderDigest, renderNotification, sendMail, smtpConfig, type MailItem } from "@/lib/notify/email";
import { postToTeams, teamsCard } from "@/lib/notify/teams";
import type { NotificationLevel } from "@/generated/prisma/enums";

/** Délais entre tentatives : 5 min, 30 min, 2 h ; au-delà, l'envoi passe en échec. */
const RETRY_MINUTES = [5, 30, 120];
const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const minute = 60_000;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

// ─── Heure locale ───────────────────────────────────────────────────────────

function zoneOffset(timestamp: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(timestamp);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - (timestamp - (timestamp % 1000));
}

/** Prochaine occurrence de hh:mm dans le fuseau de l'application (APP_TIMEZONE). */
export function nextLocalTime(now: Date, hour: number, minuteOfHour: number, timeZone = process.env.APP_TIMEZONE || "Africa/Dakar") {
  const local = new Date(now.getTime() + zoneOffset(now.getTime(), timeZone));
  for (let addDays = 0; addDays < 3; addDays++) {
    const guess = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + addDays, hour, minuteOfHour);
    const at = new Date(guess - zoneOffset(guess, timeZone));
    if (at > now) return at;
  }
  return new Date(now.getTime() + 86_400_000);
}

// ─── Répartition par canal ──────────────────────────────────────────────────

const teamsLevelOk = (minLevel: NotificationLevel, level: NotificationLevel) =>
  level === "CRITIQUE" || (minLevel === "ALERTE" && level === "ALERTE") || minLevel === "INFO";

const projectIdOf = (link: string | null) => link?.match(/^\/projets\/([^/?#]+)/)?.[1] ?? null;

/**
 * Prépare les envois des notifications nouvelles. Courriel : compte actif et accès valide,
 * famille non coupée par la personne (les critiques partent toujours) ; les informations
 * attendent le récapitulatif quotidien. Teams : alertes critiques (ou dès « Alerte » selon le
 * canal) et escalades, une seule fois par canal, et pour les projets de la direction du canal.
 */
export async function dispatchPending(now = new Date()) {
  const pending = await db.notification.findMany({
    where: { dispatchedAt: null },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: { user: { include: { organization: { select: { active: true } } } } },
  });
  if (pending.length === 0) return 0;

  const smtp = !!smtpConfig();
  const settings = await getNotificationSettings();
  const digestAt = nextLocalTime(now, settings.digestHour, settings.digestMinute);
  const channels = await db.teamsChannel.findMany({ where: { active: true } });
  const projectIds = [...new Set(pending.map((n) => projectIdOf(n.link)).filter((id): id is string => !!id))];
  const projects = channels.length
    ? await db.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, directionId: true } })
    : [];
  const directionOf = new Map(projects.map((p) => [p.id, p.directionId]));

  for (const notification of pending) {
    const user = notification.user;
    const rows = [];
    const usable = user.active && !accessBlockedReason(user, now);
    const muted = notification.level !== "CRITIQUE" && user.emailMutedFamilies.includes(familyOf(notification.category));
    if (smtp && usable && !muted) {
      const digest = notification.level === "INFO";
      rows.push({
        channel: "EMAIL" as const,
        notificationId: notification.id,
        userId: user.id,
        recipient: user.email,
        subject: notification.title,
        digest,
        nextAttemptAt: digest ? digestAt : now,
      });
    }
    // Les canaux Teams sont internes : ils relaient les alertes des comptes internes.
    if (user.profile !== "EXTERNE") {
      const projectId = projectIdOf(notification.link);
      const directionId = projectId ? directionOf.get(projectId) : null;
      const escalation = isEscalation(notification.category);
      for (const channel of channels) {
        if (channel.directionId && channel.directionId !== directionId) continue;
        if (!(teamsLevelOk(channel.minLevel, notification.level) || (escalation && channel.escalations))) continue;
        rows.push({
          channel: "TEAMS" as const,
          notificationId: notification.id,
          teamsChannelId: channel.id,
          recipient: channel.name,
          subject: notification.title,
          dedupeKey: notification.dedupeKey,
          nextAttemptAt: now,
        });
      }
    }
    if (rows.length) await db.notificationDelivery.createMany({ data: rows, skipDuplicates: true });
    await db.notification.update({ where: { id: notification.id }, data: { dispatchedAt: now } });
  }
  return pending.length;
}

// ─── Envoi ──────────────────────────────────────────────────────────────────

async function markFailure(ids: string[], attempts: number, error: unknown, now: Date) {
  const failed = attempts >= MAX_ATTEMPTS;
  await db.notificationDelivery.updateMany({
    where: { id: { in: ids } },
    data: {
      attempts,
      lastError: errorText(error),
      status: failed ? "ECHEC" : "EN_ATTENTE",
      nextAttemptAt: new Date(now.getTime() + (RETRY_MINUTES[attempts - 1] ?? 0) * minute),
    },
  });
}

const ignore = (ids: string[], reason: string) =>
  db.notificationDelivery.updateMany({ where: { id: { in: ids } }, data: { status: "IGNORE", lastError: reason } });

const asItem = (n: { level: NotificationLevel; title: string; body: string | null; link: string | null }): MailItem => ({
  level: n.level,
  title: n.title,
  body: n.body,
  link: n.link,
});

/** Envoie les messages arrivés à échéance ; chaque échec est réessayé selon RETRY_MINUTES. */
export async function processDeliveries(now = new Date()) {
  const result = { sent: 0, failed: 0, ignored: 0 };
  const smtp = !!smtpConfig();

  const due = await db.notificationDelivery.findMany({
    where: { status: "EN_ATTENTE", digest: false, nextAttemptAt: { lte: now } },
    orderBy: { nextAttemptAt: "asc" },
    take: 100,
    include: { notification: true, teamsChannel: true },
  });
  for (const delivery of due) {
    const attempts = delivery.attempts + 1;
    if (!delivery.notification) {
      await ignore([delivery.id], "Notification supprimée avant l’envoi.");
      result.ignored++;
      continue;
    }
    try {
      if (delivery.channel === "EMAIL") {
        if (!smtp) {
          await ignore([delivery.id], "Courriel non configuré.");
          result.ignored++;
          continue;
        }
        await sendMail(delivery.recipient, renderNotification(asItem(delivery.notification)));
      } else {
        if (!delivery.teamsChannel?.active) {
          await ignore([delivery.id], "Canal Teams supprimé ou désactivé.");
          result.ignored++;
          continue;
        }
        await postToTeams(
          delivery.teamsChannel.webhookUrl,
          teamsCard({ ...asItem(delivery.notification), escalation: isEscalation(delivery.notification.category) }),
        );
      }
      await db.notificationDelivery.update({
        where: { id: delivery.id },
        data: { status: "ENVOYE", attempts, sentAt: new Date(), lastError: null },
      });
      result.sent++;
    } catch (error) {
      await markFailure([delivery.id], attempts, error, now);
      result.failed++;
    }
  }

  // Récapitulatif quotidien : un courriel par personne ; ce qui a déjà été lu dans l'application est écarté.
  const digests = await db.notificationDelivery.findMany({
    where: { status: "EN_ATTENTE", digest: true, nextAttemptAt: { lte: now } },
    orderBy: { createdAt: "asc" },
    take: 1000,
    include: { notification: true },
  });
  const groups = Map.groupBy(digests, (d) => d.recipient);
  for (const [recipient, rows] of groups) {
    const unread = rows.filter((d) => d.notification && !d.notification.readAt);
    const skipped = rows.filter((d) => !unread.includes(d)).map((d) => d.id);
    if (skipped.length) {
      await ignore(skipped, "Déjà lue dans l’application avant le récapitulatif.");
      result.ignored += skipped.length;
    }
    if (unread.length === 0) continue;
    if (!smtp) {
      await ignore(unread.map((d) => d.id), "Courriel non configuré.");
      result.ignored += unread.length;
      continue;
    }
    const attempts = Math.max(...unread.map((d) => d.attempts)) + 1;
    try {
      await sendMail(recipient, renderDigest(unread.map((d) => asItem(d.notification!))));
      await db.notificationDelivery.updateMany({
        where: { id: { in: unread.map((d) => d.id) } },
        data: { status: "ENVOYE", attempts, sentAt: new Date(), lastError: null },
      });
      result.sent += unread.length;
    } catch (error) {
      await markFailure(unread.map((d) => d.id), attempts, error, now);
      result.failed += unread.length;
    }
  }
  return result;
}

// ─── Cycle complet ──────────────────────────────────────────────────────────

/**
 * Bail en base : une seule instance exécute le cycle à la fois, même si plusieurs serveurs
 * tournent. Le bail expire seul au bout de 5 minutes si le processus s'arrête en route.
 */
async function acquireLease(now: Date) {
  const until = new Date(now.getTime() + 5 * minute).toISOString();
  const rows = await db.$queryRaw<{ key: string }[]>`
    INSERT INTO "AppSetting" ("key", "value", "updatedAt")
    VALUES ('notificationLease', jsonb_build_object('until', ${until}::text), now())
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now()
    WHERE ("AppSetting"."value"->>'until')::timestamptz < now()
    RETURNING "key"`;
  return rows.length > 0;
}

const releaseLease = () =>
  db.appSetting.update({ where: { key: "notificationLease" }, data: { value: { until: new Date(0).toISOString() } } });

/** Analyse des alertes à l'intervalle prévu, répartition des nouvelles notifications, envois. */
/** Purge quotidienne du journal de traçabilité au-delà de sa durée de conservation (SF-13). */
async function purgeAuditDaily(now: Date) {
  const last = await getLastAuditPurge();
  if (last && now.getTime() - last.getTime() < 24 * 60 * minute) return null;
  try {
    const purged = await purgeExpiredAuditLogs(now);
    await setLastAuditPurge(now);
    return purged;
  } catch (error) {
    // Une purge refusée ne doit pas bloquer les envois : elle sera retentée au cycle suivant.
    console.error("[journal] purge impossible", error);
    return null;
  }
}

export async function runNotificationCycle(now = new Date(), { forceScan = false } = {}) {
  if (!(await acquireLease(now))) return null;
  try {
    const settings = await getNotificationSettings();
    const last = await getLastAlertScan();
    const scan =
      forceScan || !last || now.getTime() - last.getTime() >= settings.scanIntervalMinutes * minute ? await runAlertScan(now) : null;
    const dispatched = await dispatchPending(now);
    const delivered = await processDeliveries(now);
    const purged = await purgeAuditDaily(now);
    return { scan, dispatched, ...delivered, purged };
  } finally {
    await releaseLease();
  }
}
