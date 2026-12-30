import { db } from "@/lib/db";
import { getCurrentUser, displayName, recordAccessDenied } from "@/lib/auth/session";
import { can, isExternal, PROFILE_LABELS } from "@/lib/auth/permissions";
import { PROFILES, PROJECT_RULES, accessReview, permissionRows } from "@/lib/governance";
import { visibleProjectsWhere } from "@/lib/projects";
import { csvResponse, decimal } from "@/lib/export";
import { WORK_ITEM_LABELS } from "@/lib/planning-labels";
import { buildTree, flattenTree, workItemInclude } from "@/lib/planning";
import { RISK_STATUS_LABELS, kpiAchievement } from "@/lib/monitoring";
import { recordAccess } from "@/lib/audit";
import { activityBudget, activityInclude, activityOrder, computeActivityProgress, defaultPtbaYear, PTBA_ACTIVITY_STATUS_LABELS } from "@/lib/ptba";

import { ESCALATION_LABELS, circuitIndicators } from "@/lib/dashboard";
import { INCIDENT_SEVERITY_LABELS, INCIDENT_STATUS_LABELS } from "@/lib/incident-labels";
import { projectHealth } from "@/lib/health";
import { getAlertSettings, getHealthWeights } from "@/lib/settings";
import type { Prisma } from "@/generated/prisma/client";

const round2 = (v: number) => Math.round(v * 100) / 100;

type Viewer = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Exports Excel (CSV) filtrés selon les droits de l'utilisateur. */
export async function GET(request: Request, { params }: RouteContext<"/api/export/[jeu]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autorisé", { status: 401 });
  const { jeu } = await params;
  // Les exports portent sur des projets entiers : ils sont fermés aux externes (SF-02).
  if (isExternal(user)) {
    await recordAccessDenied(user, "Export réservé aux utilisateurs internes", `export ${jeu}`);
    return new Response("Accès refusé", { status: 403 });
  }

  const response = await dataset(jeu, user, new URL(request.url).searchParams);
  if (response.ok) {
    // Traçabilité (SF-13) : qui a extrait quel jeu de données, et combien de lignes.
    await recordAccess({
      actor: user,
      action: "EXPORT",
      entity: "Export",
      entityLabel: EXPORT_LABELS[jeu] ?? jeu,
      detail: `${response.headers.get("X-Row-Count") ?? "?"} ligne(s)`,
    });
  }
  return response;
}

const EXPORT_LABELS: Record<string, string> = {
  projets: "Portefeuille de projets",
  planning: "Planning",
  temps: "Feuilles de temps",
  kpi: "Indicateurs",
  risques: "Risques",
  diligences: "Diligences",
  budget: "Budget",
  ptba: "PTBA consolidé",
  "tableau-de-bord": "Tableau de bord par projet",
  retards: "Retards et escalades",
  incidents: "Incidents",
  droits: "Matrice des droits",
  acces: "Revue des accès",
};

async function forbidden(user: Viewer, jeu: string) {
  await recordAccessDenied(user, "Export réservé à l’administration", `export ${jeu}`);
  return new Response("Accès refusé", { status: 403 });
}

/** Périmètre du tableau de bord : projets visibles, éventuellement restreints à une direction. */
function dashboardScope(user: Viewer, params: URLSearchParams): Prisma.ProjectWhereInput {
  const visible = visibleProjectsWhere(user);
  const direction = params.get("direction");
  return direction ? { AND: [visible, { directionId: direction }] } : visible;
}

async function dataset(jeu: string, user: Viewer, params: URLSearchParams) {
  const visible = visibleProjectsWhere(user);
  const projectIds = (await db.project.findMany({ where: visible, select: { id: true } })).map((p) => p.id);

  switch (jeu) {
    case "projets": {
      const projects = await db.project.findMany({
        where: visible,
        include: { status: true, type: true, priority: true, direction: true, pole: true, lead: true, owner: true, sponsor: true },
        orderBy: { code: "asc" },
      });
      return csvResponse(
        "projets",
        ["Code", "Nom", "Statut", "Type", "Priorité", "Direction", "Pôle", "Responsable", "Chef de projet", "Sponsor", "Début", "Fin prévue", "Fin réelle", "Avancement %", "Budget prévu", "Stratégique"],
        projects.map((p) => [
          p.code, p.name, p.status.label, p.type?.label, p.priority?.label, p.direction?.name, p.pole?.name,
          p.owner ? displayName(p.owner) : "", p.lead ? displayName(p.lead) : "", p.sponsor ? displayName(p.sponsor) : "",
          p.startDate, p.endDatePlanned, p.endDateActual, decimal(p.progress), decimal(p.budgetPlanned), p.strategic ? "Oui" : "Non",
        ]),
      );
    }

    case "planning": {
      // Ordre et numérotation du planning (SF-05), projet par projet.
      const items = await db.workItem.findMany({
        where: { projectId: { in: projectIds } },
        include: { ...workItemInclude, project: { select: { code: true } } },
      });
      const byProject = Map.groupBy(items, (i) => i.projectId);
      const rows = [...byProject.values()]
        .sort((a, b) => a[0].project.code.localeCompare(b[0].project.code))
        .flatMap((list) => flattenTree(buildTree(list)).map((node) => ({ node, code: list[0].project.code })));
      return csvResponse(
        "planning",
        ["Projet", "N°", "Niveau", "Intitulé", "Responsable", "Statut", "Début", "Fin", "Avancement %", "Temps prévu (h)"],
        rows.map(({ node: i, code }) => [
          code, i.code, WORK_ITEM_LABELS[i.kind], i.name, i.owner ? displayName(i.owner) : "", i.status?.label,
          i.startDate, i.endDate, decimal(i.progress), decimal(i.plannedHours),
        ]),
      );
    }

    case "temps": {
      // Chacun exporte son temps ; les valideurs et la Direction exportent plus largement
      const where = can(user.profile, "projects.viewAll")
        ? {}
        : { OR: [{ userId: user.id }, { user: { managerId: user.id } }, { projectId: { in: projectIds } }] };
      const entries = await db.timeEntry.findMany({
        where,
        include: { user: true, project: { select: { code: true, name: true } }, workItem: true, activityType: true, timesheet: true },
        orderBy: [{ date: "desc" }],
      });
      return csvResponse(
        "temps",
        ["Date", "Intervenant", "Projet", "Activité du planning", "Type d’activité", "Heures", "Statut de la fiche", "Commentaire"],
        entries.map((e) => [
          e.date, displayName(e.user), e.project ? `${e.project.code} — ${e.project.name}` : "Hors projet",
          e.workItem?.name, e.activityType.label, decimal(e.hours), e.timesheet.status, e.comment,
        ]),
      );
    }

    case "kpi": {
      const kpis = await db.kpi.findMany({
        where: { projectId: { in: projectIds } },
        include: { project: { select: { code: true } }, type: true, owner: true, values: { orderBy: { period: "desc" } } },
      });
      return csvResponse(
        "indicateurs",
        ["Projet", "Indicateur", "Type", "Unité", "Fréquence", "Référence", "Cible", "Dernière valeur", "Période", "Taux de réalisation %", "Responsable"],
        kpis.map((k) => {
          const latest = k.values[0];
          const rate = kpiAchievement(k, latest?.value ?? null);
          return [
            k.project.code, k.name, k.type?.label, k.unit, k.frequency, decimal(k.baseline), decimal(k.target),
            decimal(latest?.value), latest?.period, rate === null ? "" : String(Math.round(rate)).replace(".", ","),
            k.owner ? displayName(k.owner) : "",
          ];
        }),
      );
    }

    case "risques": {
      const risks = await db.risk.findMany({
        where: { projectId: { in: projectIds } },
        include: { project: { select: { code: true } }, category: true, owner: true },
      });
      return csvResponse(
        "risques",
        ["Projet", "Nature", "Intitulé", "Catégorie", "Probabilité", "Impact", "Criticité", "Responsable", "Échéance", "Statut", "Plan de mitigation"],
        risks.map((r) => [
          r.project.code, r.kind, r.title, r.category?.label, r.probability, r.impact, r.probability * r.impact,
          r.owner ? displayName(r.owner) : "", r.dueDate, RISK_STATUS_LABELS[r.status], r.mitigationPlan,
        ]),
      );
    }

    case "diligences": {
      const diligences = await db.diligence.findMany({
        where: { projectId: { in: projectIds } },
        include: { project: { select: { code: true } }, owner: true, status: true, priority: true },
        orderBy: { dueDate: "asc" },
      });
      return csvResponse(
        "diligences",
        ["Projet", "Action", "Origine", "Responsable", "Émission", "Échéance", "Clôture", "Statut", "Priorité", "Commentaire"],
        diligences.map((d) => [
          d.project.code, d.title, d.origin, d.owner ? displayName(d.owner) : "", d.issuedAt, d.dueDate, d.closedAt,
          d.status.label, d.priority?.label, d.comment,
        ]),
      );
    }

    case "budget": {
      const lines = await db.budgetLine.findMany({
        where: { projectId: { in: projectIds } },
        include: { project: { select: { code: true } }, nature: true, workItem: true },
      });
      return csvResponse(
        "budget",
        ["Projet", "Ligne", "Nature", "Rattachement", "Période", "Initial", "Révisé", "Engagé", "Réalisé", "Commentaire"],
        lines.map((l) => [
          l.project.code, l.label, l.nature?.label, l.workItem?.name, l.period,
          decimal(l.initial), decimal(l.revised), decimal(l.committed), decimal(l.spent), l.comment,
        ]),
      );
    }

    case "ptba": {
      // PTBA consolidé (SF-09) : prévu de l'activité, exécution directe et part des projets liés.
      const year = params.get("exercice")
        ? await db.ptbaYear.findUnique({ where: { id: params.get("exercice")! } })
        : await defaultPtbaYear();
      if (!year) return new Response("Exercice introuvable", { status: 404 });
      const activities = await db.ptbaActivity.findMany({
        where: { yearId: year.id },
        include: activityInclude,
        orderBy: activityOrder,
      });
      return csvResponse(
        `ptba-${year.year}`,
        [
          "Exercice", "Code", "Ancien code", "Axe", "Objectif", "Résultat attendu", "IOV contributifs", "Activité",
          "Responsable", "Direction", "Début", "Fin", "Trimestres", "Statut", "Avancement %",
          "Prévu", "Engagé hors projets", "Payé hors projets", "Budget des projets imputé", "Engagé projets imputé",
          "Consommé projets imputé", "Engagé total", "Consommé total", "Solde", "Taux d'exécution %", "Projets liés (part)",
        ],
        activities.map((a) => {
          const b = activityBudget(a);
          return [
            year.year, a.code, a.legacyCode ?? "",
            a.ptbaResult ? `${a.ptbaResult.objective.axis.code} ${a.ptbaResult.objective.axis.name}` : "",
            a.ptbaResult ? `${a.ptbaResult.objective.code} ${a.ptbaResult.objective.name}` : "",
            a.ptbaResult ? `${a.ptbaResult.code} ${a.ptbaResult.statement}` : "",
            a.indicators.map((i) => i.indicator.code).join(", "),
            a.name, a.owner ? displayName(a.owner) : "", a.direction?.name, a.startDate, a.endDate,
            [a.q1 && "T1", a.q2 && "T2", a.q3 && "T3", a.q4 && "T4"].filter(Boolean).join(" "),
            PTBA_ACTIVITY_STATUS_LABELS[a.status], decimal(Math.round(computeActivityProgress(a).value * 100) / 100),
            decimal(b.planned), decimal(b.directCommitted), decimal(b.directPaid), decimal(round2(b.projectsBudget)),
            decimal(round2(b.projectsCommitted)), decimal(round2(b.projectsSpent)), decimal(round2(b.committed)),
            decimal(round2(b.paid)), decimal(round2(b.balance)), b.executionRate === null ? "Non calculable" : decimal(Math.round(b.executionRate * 10) / 10),
            a.projectLinks.map((l) => `${l.project.code} (${Number(l.contribution)} %)`).join(", "),
          ];
        }),
      );
    }

    case "tableau-de-bord": {
      // Une ligne par projet : santé, avancement, budget et circuits (SF-08).
      const scope = dashboardScope(user, params);
      const now = new Date();
      const [weights, alerts, projects, circuits] = await Promise.all([
        getHealthWeights(),
        getAlertSettings(),
        db.project.findMany({ where: scope, include: { status: true, direction: true, lead: true }, orderBy: { code: "asc" } }),
        circuitIndicators(scope, now),
      ]);
      const rows = await Promise.all(
        projects.map(async (p) => {
          const h = await projectHealth(p.id, weights, alerts, now);
          const c = circuits.perProject.get(p.id);
          return [
            p.code, p.name, p.direction?.name, p.status.label, p.lead ? displayName(p.lead) : "", p.endDatePlanned,
            decimal(Math.round(h.stats.progress * 10) / 10), h.color, Math.round(h.score),
            decimal(h.stats.budgetPlanned), decimal(h.stats.budgetSpent),
            h.stats.budgetPlanned > 0 ? decimal(Math.round(h.stats.budgetRate * 10) / 10) : "",
            c?.diligencesOpen ?? 0, c?.diligencesLate ?? 0, c?.diligencesEscalated ?? 0, c?.diligencesAwaitingValidation ?? 0,
            c?.deliverablesOpen ?? 0, c?.deliverablesLate ?? 0, c?.deliverablesAwaitingValidation ?? 0,
            c?.incidentsOpen ?? 0, c?.incidentsCritical ?? 0,
            h.stats.lateMilestones, h.stats.criticalRisks, h.stats.kpiOk, h.stats.kpiOff,
          ];
        }),
      );
      return csvResponse(
        "tableau-de-bord",
        [
          "Code", "Projet", "Direction", "Statut", "Chef de projet", "Fin prévue", "Avancement %", "Santé", "Score",
          "Budget suivi", "Dépenses", "Consommation %", "Diligences en cours", "Diligences en retard",
          "Diligences escaladées", "Diligences à valider", "Livrables attendus", "Livrables en retard",
          "Livrables à valider", "Incidents ouverts", "Incidents critiques ouverts", "Jalons dépassés", "Risques critiques",
          "Indicateurs atteints", "Indicateurs non atteints",
        ],
        rows,
      );
    }

    case "incidents": {
      // Registre des incidents (SF-10) des projets visibles.
      const incidents = await db.incident.findMany({
        where: { projectId: { in: projectIds } },
        include: { project: { select: { code: true } }, owner: true, reportedBy: true, category: true, risk: true, _count: { select: { diligences: true } } },
        orderBy: [{ project: { code: "asc" } }, { code: "asc" }],
      });
      const stamp = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: process.env.APP_TIMEZONE ?? "Africa/Dakar" });
      return csvResponse(
        "incidents",
        [
          "Projet", "N°", "Intitulé", "Survenu le", "Gravité", "Catégorie", "Statut", "Déclaré par", "Responsable du traitement",
          "Description", "Conséquences", "Mesures immédiates", "Cause", "Solution", "Résolu le", "Clos le", "Risque réalisé", "Actions correctives",
        ],
        incidents.map((i) => [
          i.project.code, i.code, i.title, stamp.format(i.occurredAt), INCIDENT_SEVERITY_LABELS[i.severity], i.category?.label,
          INCIDENT_STATUS_LABELS[i.status], i.reportedBy ? displayName(i.reportedBy) : "", i.owner ? displayName(i.owner) : "",
          i.description, i.impact, i.immediateActions, i.rootCause, i.resolution,
          i.resolvedAt ? stamp.format(i.resolvedAt) : "", i.closedAt ? stamp.format(i.closedAt) : "", i.risk?.title, i._count.diligences,
        ]),
      );
    }

    case "droits": {
      // Matrice des droits (SF-14) : profils habilités au journal ou à la gestion des comptes.
      if (!can(user.profile, "admin.audit") && !can(user.profile, "admin.users")) return forbidden(user, jeu);
      return csvResponse(
        "matrice-des-droits",
        ["Droit", ...PROFILES.map((p) => PROFILE_LABELS[p])],
        [
          ...permissionRows().map((r) => [r.label, ...PROFILES.map((p) => (r.profiles[p] ? "Oui" : "Non"))]),
          ...PROJECT_RULES.map((r) => [r.subject, r.rule]),
        ],
      );
    }

    case "acces": {
      if (!can(user.profile, "admin.users")) return forbidden(user, jeu);
      const jours = Number(params.get("jours"));
      const review = await accessReview({ inactiveDays: [30, 60, 90, 180, 365].includes(jours) ? jours : 90 });
      const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
      const groups: [string, typeof review.inactive][] = [
        [`Sans connexion depuis ${review.inactiveDays} jours`, review.inactive],
        ["Externe à l’accès échu", review.expired],
        [`Fin d’accès sous ${review.expiringDays} jours`, review.expiring],
        ["Sans N+1", review.noManager],
        ["Verrouillé", review.locked],
        ["Administrateur", review.admins],
      ];
      return csvResponse(
        "revue-des-acces",
        ["Motif", "Nom", "Courriel", "Profil", "Direction ou organisme", "Dernière connexion", "Créé le", "Fin d’accès"],
        groups.flatMap(([motif, users]) =>
          users.map((u) => [
            motif, displayName(u), u.email, PROFILE_LABELS[u.profile], u.organization?.name ?? u.direction?.code ?? "",
            day(u.lastLoginAt), day(u.createdAt), day(u.accessExpiresAt),
          ]),
        ),
      );
    }

    case "retards": {
      // Détail des retards et validations en souffrance, avec le niveau d'escalade atteint.
      const circuits = await circuitIndicators(dashboardScope(user, params));
      return csvResponse(
        "retards-escalades",
        ["Type", "Objet", "Projet", "Responsable", "Statut", "Depuis le", "Jours", "Niveau"],
        circuits.attention.map((a) => [
          a.kind, a.title, a.projectCode, a.owner, a.status, a.since, a.days, ESCALATION_LABELS[a.level],
        ]),
      );
    }

    default:
      return new Response("Jeu de données inconnu", { status: 404 });
  }
}
