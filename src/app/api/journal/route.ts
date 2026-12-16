import { db } from "@/lib/db";
import { getCurrentUser, recordAccessDenied } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { recordAccess } from "@/lib/audit";
import { auditAction } from "@/lib/audit-labels";
import { auditWhere, describeAuditFilters, parseAuditFilters } from "@/lib/audit-query";
import { csvResponse } from "@/lib/export";

/** Plafond d'un export : au-delà, l'utilisateur affine ses filtres (période, type d'objet…). */
const MAX_ROWS = 50_000;

const timestamp = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: process.env.APP_TIMEZONE ?? "Africa/Dakar",
});

/** Export CSV du journal de traçabilité, avec les filtres de la page (SF-13). */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autorisé", { status: 401 });
  if (!can(user.profile, "admin.audit")) {
    await recordAccessDenied(user, "Export du journal réservé aux profils habilités", "export journal");
    return new Response("Accès refusé", { status: 403 });
  }

  const filters = parseAuditFilters(new URL(request.url).searchParams);
  const where = auditWhere(filters);
  const total = await db.auditLog.count({ where });
  if (total > MAX_ROWS) {
    return new Response(
      `L'export est limité à ${MAX_ROWS.toLocaleString("fr-FR")} lignes (${total.toLocaleString("fr-FR")} demandées) : réduisez la période ou ajoutez un filtre.`,
      { status: 413, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }
  const logs = await db.auditLog.findMany({ where, orderBy: { createdAt: "desc" } });

  // L'export du journal est lui-même tracé, avec les filtres appliqués.
  await recordAccess({
    actor: user,
    action: "EXPORT",
    entity: "Export",
    entityLabel: "Journal de traçabilité",
    detail: `${logs.length} ligne(s) — ${describeAuditFilters(filters)}`,
  });

  return csvResponse(
    "journal-tracabilite",
    ["Date", "Utilisateur", "Action", "Type d'objet", "Identifiant", "Objet", "Donnée", "Ancienne valeur", "Nouvelle valeur", "Adresse IP"],
    logs.map((l) => [
      timestamp.format(l.createdAt), l.userName, auditAction(l.action).label, l.entity, l.entityId, l.entityLabel,
      l.field, l.oldValue, l.newValue, l.ipAddress,
    ]),
  );
}
