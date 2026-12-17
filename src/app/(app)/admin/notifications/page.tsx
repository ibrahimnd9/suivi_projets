import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { getLastAlertScan, getNotificationSettings, NOTIFICATION_SETTING_LABELS } from "@/lib/settings";
import { appUrl, smtpConfig } from "@/lib/notify/email";
import { maskWebhook } from "@/lib/notify/teams";
import { DELIVERY_CHANNEL_LABELS, DELIVERY_STATUS_LABELS } from "@/lib/notify/families";
import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, PageHeader, formatDateTime } from "@/components/ui";
import type { DeliveryChannel, DeliveryStatus, NotificationLevel } from "@/generated/prisma/enums";
import {
  retryDelivery,
  runCycleNow,
  saveNotificationSettings,
  saveTeamsChannel,
  sendTestEmail,
  testTeamsChannel,
  toggleTeamsChannel,
} from "./actions";

export const metadata: Metadata = { title: "Notifications et envois" };

const STATUS_TONES: Record<DeliveryStatus, "zinc" | "green" | "red" | "amber"> = {
  EN_ATTENTE: "amber",
  ENVOYE: "green",
  ECHEC: "red",
  IGNORE: "zinc",
};

type ChannelValues = { name: string; directionId: string | null; minLevel: NotificationLevel; escalations: boolean };

function ChannelFields({ values, directions }: { values?: ChannelValues; directions: { id: string; name: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className="label">Nom *</label>
        <input name="name" required defaultValue={values?.name} className="input" placeholder="Direction des opérations — alertes" />
      </div>
      <div>
        <label className="label">Projets concernés</label>
        <select name="directionId" defaultValue={values?.directionId ?? ""} className="input">
          <option value="">Toutes les directions</option>
          {directions.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Lien de publication Workflows {values ? "(laisser vide pour conserver)" : "*"}</label>
        <input name="webhookUrl" type="url" required={!values} className="input" placeholder="https://…" autoComplete="off" />
        <p className="mt-1 text-xs text-zinc-500">
          Dans Teams : ⋯ du canal → Workflows → « Publier dans un canal lorsqu’une requête webhook est reçue », puis copier le lien.
        </p>
      </div>
      <div>
        <label className="label">Publier à partir de</label>
        <select name="minLevel" defaultValue={values?.minLevel ?? "CRITIQUE"} className="input">
          <option value="CRITIQUE">Critique</option>
          <option value="ALERTE">Alerte</option>
        </select>
      </div>
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-zinc-700">
        <input type="checkbox" name="escalations" defaultChecked={values?.escalations ?? true} className="accent-brand-600" />
        Publier aussi les escalades et relances
      </label>
    </div>
  );
}

export default async function NotificationsAdminPage({ searchParams }: PageProps<"/admin/notifications">) {
  await requirePermission("admin.referentiels");
  const params = await searchParams;
  const status = typeof params.statut === "string" && params.statut in DELIVERY_STATUS_LABELS ? (params.statut as DeliveryStatus) : undefined;
  const channel = typeof params.canal === "string" && params.canal in DELIVERY_CHANNEL_LABELS ? (params.canal as DeliveryChannel) : undefined;

  const since = new Date(new Date().getTime() - 7 * 86_400_000);
  const [settings, lastScan, channels, directions, deliveries, counts] = await Promise.all([
    getNotificationSettings(),
    getLastAlertScan(),
    db.teamsChannel.findMany({ orderBy: { name: "asc" }, include: { direction: true } }),
    db.direction.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.notificationDelivery.findMany({
      where: { ...(status ? { status } : {}), ...(channel ? { channel } : {}) },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { notification: { select: { level: true, category: true } } },
    }),
    db.notificationDelivery.groupBy({ by: ["status"], where: { createdAt: { gte: since } }, _count: true }),
  ]);
  const smtp = smtpConfig();
  const count = (s: DeliveryStatus) => counts.find((c) => c.status === s)?._count ?? 0;
  const filterLink = (next: { statut?: string; canal?: string }) => {
    const query = new URLSearchParams({
      ...(status ? { statut: status } : {}),
      ...(channel ? { canal: channel } : {}),
      ...next,
    });
    for (const [k, v] of [...query]) if (!v) query.delete(k);
    return `/admin/notifications${query.size ? `?${query}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Notifications et envois"
        description="Moteur serveur : analyse des alertes, courriel, publication Teams, escalades et journal d’envoi."
      />

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Courriel</h2>
          {smtp ? (
            <dl className="mb-4 grid grid-cols-[9rem_1fr] gap-y-1 text-sm">
              <dt className="text-zinc-500">Serveur</dt>
              <dd>{smtp.host}:{smtp.port} {smtp.secure ? "(TLS)" : "(STARTTLS si proposé)"}</dd>
              <dt className="text-zinc-500">Expéditeur</dt>
              <dd>{smtp.from}</dd>
              <dt className="text-zinc-500">Authentification</dt>
              <dd>{smtp.user ?? "aucune"}</dd>
              <dt className="text-zinc-500">Liens des messages</dt>
              <dd>{appUrl()}</dd>
            </dl>
          ) : (
            <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              Courriel non configuré : renseigner SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM et APP_URL dans la
              configuration du serveur. Les notifications restent visibles dans l’application.
            </p>
          )}
          <ActionForm action={sendTestEmail} submitLabel="Envoyer un courriel de test" className="space-y-3">
            <input name="to" type="email" className="input" placeholder="Destinataire (par défaut : votre adresse)" />
          </ActionForm>
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Moteur</h2>
          <p className="text-sm text-zinc-600">
            Un cycle chaque minute sur le serveur : analyse des alertes toutes les {settings.scanIntervalMinutes} minutes, envoi
            immédiat des alertes et des critiques, récapitulatif des informations chaque jour à{" "}
            {String(settings.digestHour).padStart(2, "0")} h {String(settings.digestMinute).padStart(2, "0")}.
          </p>
          <p className="mt-2 text-sm text-zinc-600">Dernière analyse : {lastScan ? formatDateTime(lastScan) : "jamais"}.</p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Badge tone="amber">{count("EN_ATTENTE")} en attente</Badge>
            <Badge tone="green">{count("ENVOYE")} envoyé(s)</Badge>
            <Badge tone="red">{count("ECHEC")} en échec</Badge>
            <Badge tone="zinc">{count("IGNORE")} ignoré(s)</Badge>
            <span className="text-xs text-zinc-500">sur 7 jours</span>
          </div>
          <div className="mt-4">
            <ActionForm action={runCycleNow} submitLabel="Lancer un cycle maintenant" className="space-y-3">
              <span />
            </ActionForm>
          </div>
        </section>
      </div>

      <section className="card mb-6 p-5">
        <h2 className="mb-1 font-semibold text-brand-800">Canaux Teams</h2>
        <p className="mb-4 text-sm text-zinc-500">
          Chaque canal reçoit les alertes critiques (ou dès « Alerte ») et les escalades des projets de sa direction ; une même alerte
          n’y est publiée qu’une fois.
        </p>
        {channels.length === 0 ? (
          <EmptyState>Aucun canal Teams.</EmptyState>
        ) : (
          <table className="data-table mb-4">
            <thead>
              <tr>
                <th>Canal</th>
                <th>Projets</th>
                <th>Publie</th>
                <th>Statut</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c.id} data-id={c.id}>
                  <td>
                    <span className="font-medium">{c.name}</span>
                    <p className="font-mono text-xs text-zinc-400">{maskWebhook(c.webhookUrl)}</p>
                  </td>
                  <td>{c.direction?.name ?? "Toutes directions"}</td>
                  <td className="text-sm">
                    Dès « {c.minLevel === "ALERTE" ? "Alerte" : "Critique"} »{c.escalations ? " + escalades" : ""}
                  </td>
                  <td>{c.active ? <Badge tone="green">Actif</Badge> : <Badge tone="red">Désactivé</Badge>}</td>
                  <td className="relative">
                    <div className="flex flex-wrap items-start justify-end gap-2">
                      <ActionForm action={testTeamsChannel.bind(null, c.id)} submitLabel="Tester" className="text-left text-xs">
                        <span />
                      </ActionForm>
                      <details className="inline-block">
                        <summary className="btn btn-secondary cursor-pointer list-none px-2 py-1 text-xs">Modifier</summary>
                        <div className="absolute right-0 z-10 mt-2 w-[min(40rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-lg">
                          <ActionForm action={saveTeamsChannel.bind(null, c.id)}>
                            <ChannelFields values={c} directions={directions} />
                          </ActionForm>
                        </div>
                      </details>
                      <ActionForm action={toggleTeamsChannel.bind(null, c.id)} submitLabel={c.active ? "Désactiver" : "Réactiver"} className="text-left text-xs">
                        <span />
                      </ActionForm>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <details>
          <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">+ Ajouter un canal Teams</summary>
          <div className="mt-3">
            <ActionForm action={saveTeamsChannel.bind(null, null)} submitLabel="Ajouter" resetOnSuccess>
              <ChannelFields directions={directions} />
            </ActionForm>
          </div>
        </details>
      </section>

      <section className="card mb-6 p-5">
        <h2 className="mb-1 font-semibold text-brand-800">Escalades et récapitulatif</h2>
        <p className="mb-4 text-sm text-zinc-500">
          Retard d’une diligence : N+1 du responsable et chef de projet, puis comptes « Direction » de la direction porteuse. Validation en
          attente : relance du validateur (ou du comité), puis du chef de projet au double du délai. Jalon dépassé : commanditaire.
        </p>
        <ActionForm action={saveNotificationSettings} submitLabel="Enregistrer">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(NOTIFICATION_SETTING_LABELS) as (keyof typeof NOTIFICATION_SETTING_LABELS)[]).map((key) => (
              <div key={key}>
                <label className="label">{NOTIFICATION_SETTING_LABELS[key]}</label>
                <input name={key} type="number" min="0" defaultValue={settings[key]} className="input" />
              </div>
            ))}
          </div>
        </ActionForm>
      </section>

      <section className="card overflow-x-auto p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-brand-800">Journal d’envoi</h2>
          <div className="flex flex-wrap gap-2 text-xs">
            <Link href={filterLink({ statut: "" })} className={!status ? "font-semibold text-brand-800" : "text-brand-700 hover:underline"}>Tous</Link>
            {(Object.keys(DELIVERY_STATUS_LABELS) as DeliveryStatus[]).map((s) => (
              <Link key={s} href={filterLink({ statut: s })} className={status === s ? "font-semibold text-brand-800" : "text-brand-700 hover:underline"}>
                {DELIVERY_STATUS_LABELS[s]}
              </Link>
            ))}
            <span className="text-zinc-300">|</span>
            <Link href={filterLink({ canal: "" })} className={!channel ? "font-semibold text-brand-800" : "text-brand-700 hover:underline"}>Tous canaux</Link>
            {(Object.keys(DELIVERY_CHANNEL_LABELS) as DeliveryChannel[]).map((c) => (
              <Link key={c} href={filterLink({ canal: c })} className={channel === c ? "font-semibold text-brand-800" : "text-brand-700 hover:underline"}>
                {DELIVERY_CHANNEL_LABELS[c]}
              </Link>
            ))}
          </div>
        </div>
        {deliveries.length === 0 ? (
          <EmptyState>Aucun envoi.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Créé le</th>
                <th>Canal</th>
                <th>Destinataire</th>
                <th>Objet</th>
                <th>Statut</th>
                <th>Tentatives</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {deliveries.map((d) => (
                <tr key={d.id} data-id={d.id}>
                  <td className="whitespace-nowrap text-xs">{formatDateTime(d.createdAt)}</td>
                  <td>
                    {DELIVERY_CHANNEL_LABELS[d.channel]}
                    {d.digest && <p className="text-xs text-zinc-500">récapitulatif</p>}
                  </td>
                  <td className="text-sm">{d.recipient}</td>
                  <td className="text-sm">{d.subject}</td>
                  <td>
                    <Badge tone={STATUS_TONES[d.status]}>{DELIVERY_STATUS_LABELS[d.status]}</Badge>
                    <p className="text-xs text-zinc-500">
                      {d.status === "ENVOYE" && d.sentAt
                        ? formatDateTime(d.sentAt)
                        : d.status === "EN_ATTENTE"
                          ? `prévu ${formatDateTime(d.nextAttemptAt)}`
                          : ""}
                    </p>
                    {d.lastError && <p className="max-w-xs text-xs text-red-700">{d.lastError}</p>}
                  </td>
                  <td className="text-center">{d.attempts}</td>
                  <td>
                    {(d.status === "ECHEC" || d.status === "IGNORE") && (
                      <ActionForm action={retryDelivery.bind(null, d.id)} submitLabel="Relancer" className="text-xs">
                        <span />
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
