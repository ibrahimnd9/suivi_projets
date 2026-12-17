import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { checkStorage } from "@/lib/storage";
import { smtpConfig, appUrl } from "@/lib/notify/email";
import { getLastAlertScan, getLastAuditPurge } from "@/lib/settings";
import { latestCharter } from "@/lib/charter";
import { Badge, PageHeader, formatDateTime } from "@/components/ui";

export const metadata: Metadata = { title: "Santé de la plateforme" };

type Tone = "green" | "amber" | "red" | "zinc";
type Check = { label: string; value: string; tone: Tone; hint?: string; href?: string };

const HOUR = 3_600_000;

function timeWindows() {
  const now = Date.now();
  return { now, since24h: new Date(now - 24 * HOUR), since7d: new Date(now - 7 * 24 * HOUR) };
}

export default async function SupervisionPage() {
  await requirePermission("admin.referentiels");
  const { now, since24h, since7d } = timeWindows();

  const [storage, lastScan, lastPurge, charter, migrations, dbSize, sessions, failedLogins, denied, pendingDeliveries, failedDeliveries, auditCount, activeUsers] =
    await Promise.all([
      checkStorage(),
      getLastAlertScan(),
      getLastAuditPurge(),
      latestCharter(),
      db.$queryRaw<{ name: string; at: Date }[]>`
        SELECT migration_name AS name, finished_at AS at FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at DESC LIMIT 1`,
      db.$queryRaw<{ size: string }[]>`SELECT pg_size_pretty(pg_database_size(current_database())) AS size`,
      db.session.count({ where: { expiresAt: { gt: new Date() } } }),
      db.auditLog.count({ where: { action: "LOGIN_FAILED", createdAt: { gte: since24h } } }),
      db.auditLog.count({ where: { action: "ACCESS_DENIED", createdAt: { gte: since7d } } }),
      db.notificationDelivery.count({ where: { status: "EN_ATTENTE" } }),
      db.notificationDelivery.count({ where: { status: "ECHEC", createdAt: { gte: since7d } } }),
      db.auditLog.count(),
      db.user.count({ where: { active: true } }),
    ]);
  const accepted = charter
    ? await db.charterAcceptance.count({ where: { charterId: charter.id, user: { active: true } } })
    : 0;
  const smtp = smtpConfig();
  const scanAge = lastScan ? (now - lastScan.getTime()) / HOUR : null;

  const checks: Check[] = [
    {
      label: "Base de données",
      value: `${dbSize[0]?.size ?? "?"} · dernière migration ${migrations[0]?.name ?? "inconnue"}`,
      tone: "green",
    },
    {
      label: "Stockage des documents",
      value: storage.ok ? `Opérationnel (${storage.maxMb} Mo par fichier)` : storage.message,
      tone: storage.ok ? "green" : "red",
      href: "/admin/parametres",
    },
    {
      label: "Courriel (SMTP)",
      value: smtp ? `${smtp.host}:${smtp.port} · expéditeur ${smtp.from}` : "Non configuré : aucun courriel n’est envoyé",
      tone: smtp ? "green" : "amber",
      hint: smtp ? undefined : "Renseigner SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD et SMTP_FROM sur le serveur.",
    },
    {
      label: "Adresse publique",
      value: appUrl(),
      tone: process.env.APP_URL?.trim() ? "green" : "amber",
      hint: process.env.APP_URL?.trim() ? undefined : "APP_URL absent : les liens des courriels pointent vers localhost.",
    },
    {
      label: "Moteur d’alertes",
      value: lastScan ? `Dernière analyse le ${formatDateTime(lastScan)}` : "Aucune analyse enregistrée",
      tone: scanAge === null ? "red" : scanAge > 24 ? "red" : scanAge > 2 ? "amber" : "green",
      hint: scanAge !== null && scanAge <= 2 ? undefined : "Vérifier que le processus de notifications tourne (NOTIFICATIONS_WORKER).",
      href: "/admin/notifications",
    },
    {
      label: "Envois",
      value: `${pendingDeliveries} en attente · ${failedDeliveries} échec(s) sur 7 jours`,
      tone: failedDeliveries > 0 ? "amber" : "green",
      href: "/admin/notifications",
    },
    {
      label: "Journal de traçabilité",
      value: `${auditCount.toLocaleString("fr-FR")} événements · dernière purge ${lastPurge ? formatDateTime(lastPurge) : "jamais"}`,
      tone: "green",
      href: "/admin/journal",
    },
    {
      label: "Sécurité",
      value: `${sessions} session(s) ouverte(s) · ${failedLogins} échec(s) de connexion sur 24 h · ${denied} refus d’accès sur 7 jours`,
      tone: failedLogins > 20 ? "red" : failedLogins > 5 || denied > 50 ? "amber" : "green",
      href: "/admin/journal?action=ACCESS_DENIED",
    },
    {
      label: "Charte d’utilisation",
      value: charter ? `Version ${charter.version} · acceptée par ${accepted} compte(s) actif(s) sur ${activeUsers}` : "Aucune charte publiée",
      tone: !charter ? "zinc" : accepted < activeUsers ? "amber" : "green",
      href: "/admin/charte",
    },
  ];
  const labels: Record<Tone, string> = { green: "OK", amber: "À surveiller", red: "Anomalie", zinc: "—" };

  return (
    <>
      <PageHeader
        title="Santé de la plateforme"
        description="État vérifié à chaque affichage. Les sauvegardes de la base et des documents relèvent de l’hébergement et ne sont pas visibles ici."
      />
      <div className="card overflow-x-auto">
        <table className="data-table">
          <tbody>
            {checks.map((c) => (
              <tr key={c.label}>
                <td className="font-medium whitespace-nowrap">{c.label}</td>
                <td>
                  {c.value}
                  {c.hint && <p className="text-xs text-zinc-500">{c.hint}</p>}
                </td>
                <td><Badge tone={c.tone}>{labels[c.tone]}</Badge></td>
                <td>{c.href && <Link href={c.href} className="text-sm text-brand-700 hover:underline">Détail</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
