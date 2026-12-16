import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { getNotificationSettings, type NotificationSettings } from "@/lib/settings";
import { isLate as isDiligenceLate } from "@/lib/diligences";
import { DELIVERABLE_STATUS_LABELS } from "@/lib/deliverable-labels";
import type { DeliverableStatus } from "@/generated/prisma/enums";

/**
 * Indicateurs des circuits de diligences et de livrables (SF-08), sur un ensemble de projets.
 *
 * Les niveaux d'escalade reprennent exactement les seuils du moteur d'alertes (SF-03) :
 * retard ≥ « escalade N+1 » jours, puis ≥ « escalade direction » ; validation en attente
 * ≥ « relance » jours, puis ≥ 2 × ce délai. Le tableau montre donc ce que les alertes ont signalé.
 */

const DAY = 86_400_000;
const daysBetween = (from: Date, to: Date) => Math.floor((to.getTime() - from.getTime()) / DAY);
const average = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);

/** Fenêtre des délais de validation moyens. */
export const VALIDATION_WINDOW_DAYS = 90;

/** Statuts de livrable encore attendus (hors soumis, validé, annulé). */
const DELIVERABLE_OPEN: DeliverableStatus[] = ["PREVU", "EN_COURS", "A_CORRIGER"];

export type EscalationLevel = "RETARD" | "ESCALADE_N1" | "ESCALADE_DIRECTION" | "RELANCE" | "ESCALADE_VALIDATION";

export const ESCALATION_LABELS: Record<EscalationLevel, string> = {
  RETARD: "En retard",
  ESCALADE_N1: "Escaladé au N+1 et au chef de projet",
  ESCALADE_DIRECTION: "Escaladé à la direction",
  RELANCE: "Validateur relancé",
  ESCALADE_VALIDATION: "Validation escaladée au chef de projet",
};

export const ESCALATION_TONES: Record<EscalationLevel, "amber" | "red"> = {
  RETARD: "amber",
  ESCALADE_N1: "red",
  ESCALADE_DIRECTION: "red",
  RELANCE: "amber",
  ESCALADE_VALIDATION: "red",
};

export type AttentionItem = {
  kind: "Diligence" | "Livrable";
  id: string;
  title: string;
  projectId: string;
  projectCode: string;
  owner: string | null;
  status: string;
  /** Échéance dépassée, ou date de soumission pour une validation en attente. */
  since: Date;
  days: number;
  level: EscalationLevel;
  href: string;
};

export type ProjectCircuitRow = {
  projectId: string;
  diligencesOpen: number;
  diligencesLate: number;
  diligencesEscalated: number;
  diligencesAwaitingValidation: number;
  deliverablesOpen: number;
  deliverablesLate: number;
  deliverablesAwaitingValidation: number;
  incidentsOpen: number;
  incidentsCritical: number;
};

export type CircuitIndicators = {
  settings: NotificationSettings;
  diligences: {
    byStatus: { code: string; label: string; color: string | null; count: number }[];
    open: number;
    late: number;
    escalatedN1: number;
    escalatedDirection: number;
    awaitingValidation: number;
    reminded: number;
    validationEscalated: number;
    toCorrect: number;
    deadlineRequests: number;
    avgValidationDays: number | null;
    validatedInWindow: number;
  };
  deliverables: {
    byStatus: { code: DeliverableStatus; label: string; count: number }[];
    open: number;
    late: number;
    awaitingValidation: number;
    reminded: number;
    validationEscalated: number;
    avgValidationDays: number | null;
    validatedInWindow: number;
  };
  incidents: { open: number; critical: number; unassigned: number };
  attention: AttentionItem[];
  perProject: Map<string, ProjectCircuitRow>;
};

const person = (u: { firstName: string; lastName: string } | null) => (u ? `${u.firstName} ${u.lastName}` : null);

export async function circuitIndicators(projectWhere: Prisma.ProjectWhereInput, now = new Date()): Promise<CircuitIndicators> {
  const settings = await getNotificationSettings();
  const windowStart = new Date(now.getTime() - VALIDATION_WINDOW_DAYS * DAY);

  const [diligences, deliverables, deadlineRequests, incidents] = await Promise.all([
    db.diligence.findMany({
      where: { project: projectWhere },
      select: {
        id: true,
        title: true,
        projectId: true,
        dueDate: true,
        suspendedAt: true,
        submittedAt: true,
        validatedAt: true,
        status: { select: { code: true, label: true, color: true, meta: true, sortOrder: true } },
        owner: { select: { firstName: true, lastName: true } },
        project: { select: { code: true } },
      },
    }),
    db.deliverable.findMany({
      where: { project: projectWhere },
      select: {
        id: true,
        name: true,
        projectId: true,
        status: true,
        dueDate: true,
        submittedAt: true,
        validatedAt: true,
        owner: { select: { firstName: true, lastName: true } },
        project: { select: { code: true } },
      },
    }),
    db.diligenceDeadlineRequest.count({ where: { status: "EN_ATTENTE", diligence: { project: projectWhere } } }),
    db.incident.findMany({
      where: { project: projectWhere, status: { in: ["OUVERT", "EN_TRAITEMENT"] } },
      select: { projectId: true, severity: true, ownerId: true },
    }),
  ]);

  const perProject = new Map<string, ProjectCircuitRow>();
  const row = (projectId: string) => {
    let r = perProject.get(projectId);
    if (!r) {
      r = {
        projectId,
        diligencesOpen: 0,
        diligencesLate: 0,
        diligencesEscalated: 0,
        diligencesAwaitingValidation: 0,
        deliverablesOpen: 0,
        deliverablesLate: 0,
        deliverablesAwaitingValidation: 0,
        incidentsOpen: 0,
        incidentsCritical: 0,
      };
      perProject.set(projectId, r);
    }
    return r;
  };
  const attention: AttentionItem[] = [];
  const reminder = settings.validationReminderDays;

  // ── Diligences
  const statusCounts = new Map<string, { code: string; label: string; color: string | null; count: number; order: number }>();
  const d = { open: 0, late: 0, escalatedN1: 0, escalatedDirection: 0, awaitingValidation: 0, reminded: 0, validationEscalated: 0, toCorrect: 0 };
  const diligenceDelays: number[] = [];
  for (const item of diligences) {
    const s = statusCounts.get(item.status.code) ?? { code: item.status.code, label: item.status.label, color: item.status.color, count: 0, order: item.status.sortOrder };
    s.count += 1;
    statusCounts.set(item.status.code, s);
    const done = (item.status.meta as { done?: boolean } | null)?.done === true;
    const r = row(item.projectId);
    if (!done) {
      d.open += 1;
      r.diligencesOpen += 1;
    }
    if (item.status.code === "A_CORRIGER") d.toCorrect += 1;
    if (item.validatedAt && item.submittedAt && item.validatedAt >= windowStart) {
      diligenceDelays.push((item.validatedAt.getTime() - item.submittedAt.getTime()) / DAY);
    }
    const base = {
      kind: "Diligence" as const,
      id: item.id,
      title: item.title,
      projectId: item.projectId,
      projectCode: item.project.code,
      owner: person(item.owner),
      status: item.status.label,
      href: `/projets/${item.projectId}/diligences/${item.id}`,
    };
    if (item.status.code === "ACHEVEE_VALIDATION" && item.submittedAt) {
      d.awaitingValidation += 1;
      r.diligencesAwaitingValidation += 1;
      const waiting = daysBetween(item.submittedAt, now);
      if (waiting >= reminder) {
        const escalated = waiting >= 2 * reminder;
        if (escalated) d.validationEscalated += 1;
        else d.reminded += 1;
        attention.push({ ...base, since: item.submittedAt, days: waiting, level: escalated ? "ESCALADE_VALIDATION" : "RELANCE" });
      }
    }
    if (isDiligenceLate(item, now)) {
      const late = daysBetween(item.dueDate!, now);
      d.late += 1;
      r.diligencesLate += 1;
      const level: EscalationLevel =
        late >= settings.directionEscalationDays ? "ESCALADE_DIRECTION" : late >= settings.escalationDays ? "ESCALADE_N1" : "RETARD";
      if (level === "ESCALADE_DIRECTION") d.escalatedDirection += 1;
      if (level === "ESCALADE_N1") d.escalatedN1 += 1;
      if (level !== "RETARD") r.diligencesEscalated += 1;
      attention.push({ ...base, since: item.dueDate!, days: late, level });
    }
  }

  // ── Livrables
  const deliverableCounts = new Map<DeliverableStatus, number>();
  const l = { open: 0, late: 0, awaitingValidation: 0, reminded: 0, validationEscalated: 0 };
  const deliverableDelays: number[] = [];
  for (const item of deliverables) {
    deliverableCounts.set(item.status, (deliverableCounts.get(item.status) ?? 0) + 1);
    const r = row(item.projectId);
    const base = {
      kind: "Livrable" as const,
      id: item.id,
      title: item.name,
      projectId: item.projectId,
      projectCode: item.project.code,
      owner: person(item.owner),
      status: DELIVERABLE_STATUS_LABELS[item.status],
      href: `/projets/${item.projectId}/livrables#livrable-${item.id}`,
    };
    if (item.validatedAt && item.submittedAt && item.validatedAt >= windowStart) {
      deliverableDelays.push((item.validatedAt.getTime() - item.submittedAt.getTime()) / DAY);
    }
    if (DELIVERABLE_OPEN.includes(item.status)) {
      l.open += 1;
      r.deliverablesOpen += 1;
      if (item.dueDate && item.dueDate < now) {
        l.late += 1;
        r.deliverablesLate += 1;
        attention.push({ ...base, since: item.dueDate, days: daysBetween(item.dueDate, now), level: "RETARD" });
      }
    }
    if (item.status === "LIVRE" && item.submittedAt) {
      l.awaitingValidation += 1;
      r.deliverablesAwaitingValidation += 1;
      const waiting = daysBetween(item.submittedAt, now);
      if (waiting >= reminder) {
        const escalated = waiting >= 2 * reminder;
        if (escalated) l.validationEscalated += 1;
        else l.reminded += 1;
        attention.push({ ...base, since: item.submittedAt, days: waiting, level: escalated ? "ESCALADE_VALIDATION" : "RELANCE" });
      }
    }
  }

  // ── Incidents ouverts (SF-10)
  for (const incident of incidents) {
    const r = row(incident.projectId);
    r.incidentsOpen += 1;
    if (incident.severity === "CRITIQUE") r.incidentsCritical += 1;
  }

  // Les plus graves d'abord (escalades), puis les plus anciens.
  const severity: Record<EscalationLevel, number> = { ESCALADE_DIRECTION: 0, ESCALADE_VALIDATION: 1, ESCALADE_N1: 2, RELANCE: 3, RETARD: 4 };
  attention.sort((a, b) => severity[a.level] - severity[b.level] || b.days - a.days);

  return {
    settings,
    diligences: {
      byStatus: [...statusCounts.values()]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ code: s.code, label: s.label, color: s.color, count: s.count })),
      ...d,
      deadlineRequests,
      avgValidationDays: average(diligenceDelays),
      validatedInWindow: diligenceDelays.length,
    },
    deliverables: {
      byStatus: (Object.keys(DELIVERABLE_STATUS_LABELS) as DeliverableStatus[])
        .map((code) => ({ code, label: DELIVERABLE_STATUS_LABELS[code], count: deliverableCounts.get(code) ?? 0 }))
        .filter((s) => s.count > 0),
      ...l,
      avgValidationDays: average(deliverableDelays),
      validatedInWindow: deliverableDelays.length,
    },
    incidents: {
      open: incidents.length,
      critical: incidents.filter((i) => i.severity === "CRITIQUE").length,
      unassigned: incidents.filter((i) => !i.ownerId).length,
    },
    attention,
    perProject,
  };
}
