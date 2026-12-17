"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_SETTING_LABELS,
  getNotificationSettings,
  saveSetting,
  type NotificationSettings,
} from "@/lib/settings";
import { renderNotification, sendMail, smtpConfig } from "@/lib/notify/email";
import { maskWebhook, postToTeams, teamsCard, webhookUrlError } from "@/lib/notify/teams";
import { runNotificationCycle } from "@/lib/notify/engine";
import { NotificationLevel } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

const PATH = "/admin/notifications";
const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Courriel de test : vérifie les paramètres SMTP sans attendre une vraie alerte. */
export async function sendTestEmail(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.referentiels");
  if (!smtpConfig()) return { error: "Le courriel n’est pas configuré : renseigner SMTP_HOST et les paramètres associés sur le serveur." };
  const to = String(formData.get("to") ?? "").trim() || actor.email;
  if (!z.email().safeParse(to).success) return { error: "Adresse invalide." };
  try {
    await sendMail(
      to,
      renderNotification({
        level: "INFO",
        title: "Courriel de test SYNAP-SUIVI",
        body: `Envoyé par ${actor.firstName} ${actor.lastName} depuis l’administration : les paramètres d’envoi fonctionnent.`,
        link: PATH,
      }),
    );
  } catch (error) {
    return { error: `Échec de l’envoi : ${errorText(error)}` };
  }
  await audit({ actor, action: "UPDATE", entity: "Notifications", entityLabel: "Courriel de test", newValue: to });
  return { success: `Courriel de test envoyé à ${to}.` };
}

/** Exécute un cycle complet sans attendre la minute suivante (analyse comprise). */
export async function runCycleNow(): Promise<FormState> {
  await requirePermission("admin.referentiels");
  const result = await runNotificationCycle(new Date(), { forceScan: true });
  revalidatePath(PATH);
  if (!result) return { error: "Un cycle est déjà en cours : réessayer dans un instant." };
  return {
    success: `Analyse : ${result.scan?.created ?? 0} nouvelle(s) alerte(s). Envois : ${result.sent} réussi(s), ${result.failed} en échec, ${result.ignored} ignoré(s).`,
  };
}

// ─── Canaux Teams ───────────────────────────────────────────────────────────

const channelSchema = z.object({
  name: z.string().trim().min(2, "Nom du canal requis."),
  webhookUrl: z.string().trim().optional(),
  directionId: z
    .string()
    .optional()
    .transform((v) => v || null),
  minLevel: z.enum(NotificationLevel),
  escalations: z.boolean(),
});

const LEVEL_LABELS = { INFO: "Information", ALERTE: "Alerte", CRITIQUE: "Critique" } as const;

export async function saveTeamsChannel(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.referentiels");
  const parsed = channelSchema.safeParse({
    name: formData.get("name") ?? "",
    webhookUrl: formData.get("webhookUrl") ?? undefined,
    directionId: formData.get("directionId") ?? undefined,
    minLevel: formData.get("minLevel") ?? "CRITIQUE",
    escalations: formData.get("escalations") === "on",
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { webhookUrl, ...data } = parsed.data;
  // À la modification, un lien laissé vide conserve le lien enregistré
  if (webhookUrl || !id) {
    const error = webhookUrl ? webhookUrlError(webhookUrl) : "Lien de publication requis.";
    if (error) return { fieldErrors: { webhookUrl: [error] } };
  }
  const duplicate = await db.teamsChannel.findUnique({ where: { name: data.name } });
  if (duplicate && duplicate.id !== id) return { fieldErrors: { name: ["Un canal porte déjà ce nom."] } };

  const describe = (c: { minLevel: NotificationLevel; escalations: boolean; directionId: string | null }, direction: string | null) =>
    `dès « ${LEVEL_LABELS[c.minLevel]} »${c.escalations ? ", escalades" : ""}, ${direction ?? "toutes directions"}`;
  const direction = data.directionId ? (await db.direction.findUnique({ where: { id: data.directionId } }))?.name ?? null : null;

  if (id) {
    const before = await db.teamsChannel.findUnique({ where: { id }, include: { direction: true } });
    if (!before) return { error: "Canal introuvable." };
    await db.teamsChannel.update({ where: { id }, data: { ...data, ...(webhookUrl ? { webhookUrl } : {}) } });
    await audit({
      actor,
      action: "UPDATE",
      entity: "Canal Teams",
      entityId: id,
      entityLabel: data.name,
      oldValue: describe(before, before.direction?.name ?? null),
      newValue: `${describe(data, direction)}${webhookUrl ? " — lien de publication remplacé" : ""}`,
    });
    revalidatePath(PATH);
    return { success: "Canal mis à jour." };
  }
  const created = await db.teamsChannel.create({ data: { ...data, webhookUrl: webhookUrl! } });
  await audit({
    actor,
    action: "CREATE",
    entity: "Canal Teams",
    entityId: created.id,
    entityLabel: created.name,
    newValue: `${describe(data, direction)} — ${maskWebhook(created.webhookUrl)}`,
  });
  revalidatePath(PATH);
  return { success: `Canal « ${created.name} » ajouté. Utilisez « Tester » pour vérifier la publication.` };
}

export async function testTeamsChannel(id: string): Promise<FormState> {
  const actor = await requirePermission("admin.referentiels");
  const channel = await db.teamsChannel.findUnique({ where: { id } });
  if (!channel) return { error: "Canal introuvable." };
  try {
    await postToTeams(
      channel.webhookUrl,
      teamsCard({
        level: "INFO",
        title: "Message de test SYNAP-SUIVI",
        body: `Publié par ${actor.firstName} ${actor.lastName} : ce canal recevra les alertes ${LEVEL_LABELS[channel.minLevel].toLowerCase()}s${channel.escalations ? " et les escalades" : ""}.`,
        link: PATH,
      }),
    );
  } catch (error) {
    return { error: `Échec de la publication : ${errorText(error)}` };
  }
  return { success: "Message de test publié." };
}

export async function toggleTeamsChannel(id: string): Promise<FormState> {
  const actor = await requirePermission("admin.referentiels");
  const channel = await db.teamsChannel.findUnique({ where: { id } });
  if (!channel) return { error: "Canal introuvable." };
  await db.teamsChannel.update({ where: { id }, data: { active: !channel.active } });
  await audit({
    actor,
    action: "UPDATE",
    entity: "Canal Teams",
    entityId: id,
    entityLabel: channel.name,
    field: "Statut",
    oldValue: channel.active ? "Actif" : "Désactivé",
    newValue: channel.active ? "Désactivé" : "Actif",
  });
  revalidatePath(PATH);
  return { success: channel.active ? "Canal désactivé." : "Canal réactivé." };
}

// ─── Paramètres et journal ──────────────────────────────────────────────────

const settingsSchema = z
  .object({
    escalationDays: z.coerce.number().int().min(1).max(90),
    directionEscalationDays: z.coerce.number().int().min(1).max(180),
    validationReminderDays: z.coerce.number().int().min(1).max(60),
    milestoneEscalationDays: z.coerce.number().int().min(1).max(90),
    digestHour: z.coerce.number().int().min(0).max(23),
    digestMinute: z.coerce.number().int().min(0).max(59),
    scanIntervalMinutes: z.coerce.number().int().min(5).max(240),
  })
  .refine((d) => d.directionEscalationDays > d.escalationDays, {
    message: "L’escalade à la direction doit venir après la première escalade.",
  });

export async function saveNotificationSettings(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.referentiels");
  const parsed = settingsSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const before = await getNotificationSettings();
  await saveSetting("notificationSettings", parsed.data);
  for (const key of Object.keys(DEFAULT_NOTIFICATION_SETTINGS) as (keyof NotificationSettings)[]) {
    if (before[key] !== parsed.data[key]) {
      await audit({
        actor,
        action: "UPDATE",
        entity: "Paramètres",
        entityLabel: "Envois et escalades",
        field: NOTIFICATION_SETTING_LABELS[key],
        oldValue: String(before[key]),
        newValue: String(parsed.data[key]),
      });
    }
  }
  revalidatePath(PATH);
  return { success: "Paramètres enregistrés." };
}

/** Remet en file un envoi en échec ou ignoré ; il repart au cycle suivant. */
export async function retryDelivery(id: string): Promise<FormState> {
  const actor = await requirePermission("admin.referentiels");
  const delivery = await db.notificationDelivery.findUnique({ where: { id } });
  if (!delivery || delivery.status === "ENVOYE" || delivery.status === "EN_ATTENTE") return { error: "Envoi introuvable ou déjà traité." };
  await db.notificationDelivery.update({
    where: { id },
    data: { status: "EN_ATTENTE", attempts: 0, nextAttemptAt: new Date(), digest: false },
  });
  await audit({
    actor,
    action: "UPDATE",
    entity: "Notifications",
    entityId: id,
    entityLabel: `Envoi « ${delivery.subject} »`,
    field: "Relance",
    oldValue: delivery.lastError,
    newValue: delivery.recipient,
  });
  revalidatePath(PATH);
  return { success: "Envoi remis en file : il part au prochain cycle." };
}
