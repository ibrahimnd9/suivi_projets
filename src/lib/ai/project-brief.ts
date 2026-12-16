import "server-only";
import { db } from "@/lib/db";
import { PROJECT_ROLE_LABELS } from "@/lib/auth/permissions";
import { RISK_STATUS_LABELS, budgetTotals, isDiligenceLate, isRiskOpen, riskLevel } from "@/lib/monitoring";
import { MILESTONE_STATUS_LABELS } from "@/lib/planning-labels";
import { DELIVERABLE_STATUS_LABELS } from "@/lib/deliverable-labels";
import { INCIDENT_SEVERITY_LABELS, INCIDENT_STATUS_LABELS, isIncidentOpen } from "@/lib/incident-labels";
import type { AiPrompt } from "@/lib/ai/providers";

/**
 * Données transmises pour la synthèse d'un projet (minimisation, SF-14) :
 * - jamais un projet confidentiel ;
 * - aucune personne nommée : chacun est désigné par son rôle, et les noms, courriels et
 *   numéros présents dans les textes libres sont remplacés ;
 * - ni documents, ni pièces, ni commentaires, ni temps saisis, ni montants détaillés par ligne.
 */
export const BRIEF_FIELDS = [
  "Projet : intitulé, objectif général, statut, avancement, dates, budget consolidé (prévu, engagé, consommé)",
  "Jalons : intitulé, échéance, statut",
  "Diligences : effectifs par statut ; diligences en retard (intitulé, échéance, retard, rôle du responsable)",
  "Livrables : effectifs par statut",
  "Risques ouverts : intitulé, criticité, statut",
  "Incidents ouverts : intitulé, gravité, statut",
  "Décisions des 90 derniers jours : intitulé, date",
];

export const EXCLUDED_DATA = [
  "Projets marqués confidentiels",
  "Noms, courriels et numéros de téléphone des personnes",
  "Documents, pièces jointes et comptes rendus",
  "Commentaires, motifs de rejet, fiches de temps",
  "Descriptions détaillées des risques et incidents",
];

const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Remplace les noms connus, courriels et numéros dans un texte libre. Une seule passe : un
 * remplacement déjà fait (« [Chef de projet] ») n'est pas réexaminé.
 */
export function scrubText(text: string | null, people: { first: string; last: string; role: string }[]) {
  if (!text) return text;
  const forms = new Map<string, string>();
  for (const p of people) {
    for (const form of [`${p.first} ${p.last}`, `${p.last} ${p.first}`, p.last]) {
      const key = form.trim().toLocaleLowerCase("fr");
      if (key.length >= 3 && !forms.has(key)) forms.set(key, p.role);
    }
  }
  const out = text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[courriel]")
    .replace(/(\+?\d[\d .-]{7,}\d)/g, "[numéro]");
  if (forms.size === 0) return out;
  const alternatives = [...forms.keys()].sort((x, y) => y.length - x.length).map(escape).join("|");
  return out.replace(new RegExp(`(?<![\\p{L}])(${alternatives})(?![\\p{L}])`, "giu"), (m) => `[${forms.get(m.toLocaleLowerCase("fr")) ?? "personne"}]`);
}

export type ProjectBrief = { projectCode: string; confidential: boolean; payload: Record<string, unknown>; prompt: AiPrompt };

export async function buildProjectBrief(projectId: string, now = new Date()): Promise<ProjectBrief | null> {
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: {
      status: true,
      members: true,
      milestones: { orderBy: { dueDate: "asc" } },
      diligences: { include: { status: true } },
      deliverables: { select: { status: true } },
      risks: true,
      incidents: true,
      decisions: { where: { decidedAt: { gte: new Date(now.getTime() - 90 * 86_400_000) } }, orderBy: { decidedAt: "desc" } },
      budgetLines: true,
    },
  });
  if (!project) return null;

  // Rôle de chacun sur le projet ; les autres personnes de l'organisation restent anonymes.
  const roleOf = new Map<string, string>();
  if (project.sponsorId) roleOf.set(project.sponsorId, "Sponsor");
  if (project.ownerId) roleOf.set(project.ownerId, "Responsable du projet");
  for (const m of project.members) if (!roleOf.has(m.userId)) roleOf.set(m.userId, PROJECT_ROLE_LABELS[m.role]);
  if (project.leadId) roleOf.set(project.leadId, "Chef de projet");
  const role = (id: string | null) => (id ? (roleOf.get(id) ?? "Intervenant") : "Non affecté");
  const users = await db.user.findMany({ select: { id: true, firstName: true, lastName: true } });
  const people = users.map((u) => ({ first: u.firstName, last: u.lastName, role: roleOf.get(u.id) ?? "personne" }));
  const clean = (t: string | null) => scrubText(t, people);

  const count = <T,>(items: T[], key: (i: T) => string) =>
    items.reduce<Record<string, number>>((acc, i) => ((acc[key(i)] = (acc[key(i)] ?? 0) + 1), acc), {});
  const budget = budgetTotals(project.budgetLines);
  const late = project.diligences.filter((d) => isDiligenceLate(d, now));

  const payload = {
    projet: {
      intitule: clean(project.name),
      objectif: clean(project.goal),
      statut: project.status.label,
      avancement: `${Number(project.progress)} %`,
      debut: day(project.startDate),
      finPrevue: day(project.endDatePlanned),
      budget: { prevu: budget.revised, engage: budget.committed, consomme: budget.spent, tauxConsommation: `${Math.round(budget.consumptionRate)} %` },
    },
    jalons: project.milestones.map((m) => ({ intitule: clean(m.name), echeance: day(m.dueDate), statut: MILESTONE_STATUS_LABELS[m.status] })),
    diligences: {
      total: project.diligences.length,
      parStatut: count(project.diligences, (d) => d.status.label),
      enRetard: late.map((d) => ({
        intitule: clean(d.title),
        echeance: day(d.dueDate),
        joursDeRetard: d.dueDate ? Math.floor((now.getTime() - d.dueDate.getTime()) / 86_400_000) : null,
        responsable: role(d.ownerId),
      })),
    },
    livrables: count(project.deliverables, (d) => DELIVERABLE_STATUS_LABELS[d.status]),
    risquesOuverts: project.risks
      .filter((r) => isRiskOpen(r.status))
      .sort((a, b) => b.probability * b.impact - a.probability * a.impact)
      .map((r) => ({ intitule: clean(r.title), criticite: `${riskLevel(r.probability, r.impact).label} (${r.probability * r.impact}/25)`, statut: RISK_STATUS_LABELS[r.status] })),
    incidentsOuverts: project.incidents
      .filter((i) => isIncidentOpen(i.status))
      .map((i) => ({ intitule: clean(i.title), gravite: INCIDENT_SEVERITY_LABELS[i.severity], statut: INCIDENT_STATUS_LABELS[i.status] })),
    decisionsRecentes: project.decisions.map((d) => ({ intitule: clean(d.title), date: day(d.decidedAt) })),
  };

  const prompt: AiPrompt = {
    system:
      "Tu es l’assistant de suivi de projets d’une administration publique. Rédige en français, sur un ton factuel, une synthèse de la situation du projet en 150 à 250 mots : état d’avancement, points d’attention (retards, risques, incidents), décisions récentes, prochaines échéances. N’invente aucune information absente des données ; signale ce qui manque. Ne cite aucune personne autrement que par son rôle.",
    user: `Données du projet (JSON) :\n${JSON.stringify(payload, null, 2)}`,
  };
  return { projectCode: project.code, confidential: project.confidential, payload, prompt };
}
