import "server-only";
import { db } from "@/lib/db";
import { isLate, milestoneState, workItemInclude } from "@/lib/planning";
import { isDiligenceLate, isRiskOpen, riskLevel, budgetTotals } from "@/lib/monitoring";
import { weekStartOf, weekKey } from "@/lib/timesheet-utils";
import { getAlertSettings, getLastAlertScan, getNotificationSettings, setLastAlertScan } from "@/lib/settings";
import { committeeLabel, committeeValidators } from "@/lib/teams";
import type { NotificationLevel } from "@/generated/prisma/enums";

type Draft = {
  userIds: string[];
  level: NotificationLevel;
  category: string;
  title: string;
  body?: string;
  link?: string;
  dedupeKey: string;
};

const day = 86_400_000;
const dayKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Analyse l'ensemble des projets et crée les notifications manquantes.
 * Les alertes sont dédupliquées : une même situation ne génère qu'une notification par personne.
 */
export async function runAlertScan(now = new Date()) {
  const settings = await getAlertSettings();
  const escalation = await getNotificationSettings();
  const daysSince = (date: Date) => Math.floor((now.getTime() - date.getTime()) / day);
  const soon = new Date(now.getTime() + settings.dueSoonDays * day);
  const drafts: Draft[] = [];

  const projects = await db.project.findMany({
    include: {
      status: true,
      members: true,
      workItems: { include: { ...workItemInclude, children: { select: { id: true } } } },
      milestones: true,
      diligences: {
        include: {
          status: true,
          owner: { select: { managerId: true, firstName: true, lastName: true } },
          validatorTeam: { include: { members: { include: { user: { select: { active: true, profile: true } } } } } },
        },
      },
      risks: true,
      budgetLines: true,
      deliverables: {
        where: { status: { in: ["PREVU", "EN_COURS", "A_CORRIGER", "LIVRE"] } },
        include: { validatorTeam: { include: { members: { include: { user: { select: { active: true, profile: true } } } } } } },
      },
    },
  });

  // Direction porteuse : ses comptes « Direction » reçoivent les escalades de second niveau
  const directors = await db.user.findMany({
    where: { profile: "DIRECTION", active: true, directionId: { not: null } },
    select: { id: true, directionId: true },
  });

  for (const project of projects) {
    const closed = (project.status.meta as { closed?: boolean } | null)?.closed === true;
    if (closed) continue;

    const managers = [project.leadId, project.ownerId].filter((id): id is string => !!id);
    const team = [...new Set([...managers, ...project.members.map((m) => m.userId)])];
    const link = `/projets/${project.id}`;

    // Tâches en retard ou arrivant à échéance
    for (const item of project.workItems) {
      if (item.children?.length) continue;
      const recipients = [...new Set([item.ownerId, ...item.assignees.map((a) => a.userId), ...managers].filter((id): id is string => !!id))];
      if (recipients.length === 0) continue;
      if (isLate(item, now)) {
        drafts.push({
          userIds: recipients,
          level: "ALERTE",
          category: "TACHE_RETARD",
          title: `Tâche en retard : ${item.name}`,
          body: `${project.code} — échéance dépassée le ${dayKey(item.endDate!)}.`,
          link: `${link}/planification`,
          dedupeKey: `tache-retard:${item.id}:${dayKey(item.endDate!)}`,
        });
      } else if (item.endDate && item.endDate <= soon) {
        drafts.push({
          userIds: recipients,
          level: "INFO",
          category: "TACHE_ECHEANCE",
          title: `Tâche à échéance proche : ${item.name}`,
          body: `${project.code} — à terminer avant le ${dayKey(item.endDate)}.`,
          link: `${link}/planification`,
          dedupeKey: `tache-echeance:${item.id}:${dayKey(item.endDate)}`,
        });
      }
    }

    // Jalons
    for (const milestone of project.milestones) {
      const state = milestoneState(milestone, now);
      const recipients = [...new Set([milestone.ownerId, ...managers].filter((id): id is string => !!id))];
      if (recipients.length === 0) continue;
      if (state.tone === "red" && project.sponsorId && daysSince(milestone.dueDate) >= escalation.milestoneEscalationDays) {
        drafts.push({
          userIds: [project.sponsorId, ...managers],
          level: "CRITIQUE",
          category: "ESCALADE_JALON",
          title: `Escalade — jalon dépassé depuis ${daysSince(milestone.dueDate)} jours : ${milestone.name}`,
          body: `${project.code} — ${project.name}. Prévu le ${dayKey(milestone.dueDate)}.`,
          link: `${link}/jalons`,
          dedupeKey: `escalade-jalon:${milestone.id}:${dayKey(milestone.dueDate)}`,
        });
      }
      if (state.tone === "red") {
        drafts.push({
          userIds: recipients,
          level: "CRITIQUE",
          category: "JALON_DEPASSE",
          title: `Jalon dépassé : ${milestone.name}`,
          body: `${project.code} — prévu le ${dayKey(milestone.dueDate)}.`,
          link: `${link}/jalons`,
          dedupeKey: `jalon-depasse:${milestone.id}:${dayKey(milestone.dueDate)}`,
        });
      } else if (state.tone === "amber" && milestone.status === "PREVU") {
        drafts.push({
          userIds: recipients,
          level: "ALERTE",
          category: "JALON_PROCHE",
          title: `Jalon imminent : ${milestone.name}`,
          body: `${project.code} — prévu le ${dayKey(milestone.dueDate)}.`,
          link: `${link}/jalons`,
          dedupeKey: `jalon-proche:${milestone.id}:${dayKey(milestone.dueDate)}`,
        });
      }
    }

    // Livrables (SF-07) : retard de livraison, puis relance et escalade des validations en attente
    for (const deliverable of project.deliverables) {
      if (deliverable.status !== "LIVRE") {
        if (!deliverable.dueDate || deliverable.dueDate >= now) continue;
        const recipients = [...new Set([deliverable.ownerId, ...managers].filter((id): id is string => !!id))];
        if (recipients.length === 0) continue;
        drafts.push({
          userIds: recipients,
          level: "ALERTE",
          category: "LIVRABLE_RETARD",
          title: `Livrable en retard : ${deliverable.name}`,
          body: `${project.code} — attendu le ${dayKey(deliverable.dueDate)}.`,
          link: `${link}/livrables#livrable-${deliverable.id}`,
          dedupeKey: `livrable-retard:${deliverable.id}:${dayKey(deliverable.dueDate)}`,
        });
        continue;
      }
      if (!deliverable.submittedAt) continue;
      const waiting = daysSince(deliverable.submittedAt);
      if (waiting < escalation.validationReminderDays) continue;
      const submitted = dayKey(deliverable.submittedAt);
      const validators = deliverable.validatorId
        ? [deliverable.validatorId]
        : deliverable.validatorTeam
          ? committeeValidators(deliverable.validatorTeam.members, deliverable.ownerId)
          : managers.filter((id) => id !== deliverable.ownerId);
      drafts.push({
        userIds: validators,
        level: "ALERTE",
        category: "RELANCE_VALIDATION_LIVRABLE",
        title: `Relance — livrable à valider depuis ${waiting} jours : ${deliverable.name}`,
        body: `${project.code} — soumis le ${submitted}.`,
        link: `${link}/livrables#livrable-${deliverable.id}`,
        dedupeKey: `relance-livrable:${deliverable.id}:${submitted}`,
      });
      if (waiting >= 2 * escalation.validationReminderDays && managers.length) {
        drafts.push({
          userIds: managers,
          level: "CRITIQUE",
          category: "ESCALADE_VALIDATION_LIVRABLE",
          title: `Escalade — livrable sans décision depuis ${waiting} jours : ${deliverable.name}`,
          body: `${project.code} — soumis le ${submitted}, toujours en attente du validateur.`,
          link: `${link}/livrables#livrable-${deliverable.id}`,
          dedupeKey: `escalade-livrable:${deliverable.id}:${submitted}`,
        });
      }
    }

    // Validations en attente : relance du validateur, puis du chef de projet (SF-03)
    for (const diligence of project.diligences) {
      if (diligence.status.code !== "ACHEVEE_VALIDATION" || !diligence.submittedAt) continue;
      const waiting = daysSince(diligence.submittedAt);
      if (waiting < escalation.validationReminderDays) continue;
      const submitted = dayKey(diligence.submittedAt);
      const validators = diligence.validatorId
        ? [diligence.validatorId]
        : diligence.validatorTeam
          ? committeeValidators(diligence.validatorTeam.members, diligence.ownerId)
          : managers;
      drafts.push({
        userIds: validators,
        level: "ALERTE",
        category: "RELANCE_VALIDATION",
        title: `Relance — validation en attente depuis ${waiting} jours : ${diligence.title}`,
        body: `${project.code} — soumise le ${submitted}${diligence.validatorTeam ? ` (${committeeLabel(diligence.validatorTeam.name)})` : ""}.`,
        link: `${link}/diligences/${diligence.id}`,
        dedupeKey: `relance-validation:${diligence.id}:${submitted}`,
      });
      if (waiting >= 2 * escalation.validationReminderDays && managers.length) {
        drafts.push({
          userIds: managers,
          level: "CRITIQUE",
          category: "ESCALADE_VALIDATION",
          title: `Escalade — validation bloquée depuis ${waiting} jours : ${diligence.title}`,
          body: `${project.code} — soumise le ${submitted}, toujours sans décision du validateur.`,
          link: `${link}/diligences/${diligence.id}`,
          dedupeKey: `escalade-validation:${diligence.id}:${submitted}`,
        });
      }
    }

    // Diligences en retard, puis escalades au N+1 du responsable et à la direction
    for (const diligence of project.diligences) {
      if (!isDiligenceLate(diligence, now)) continue;
      const lateDays = daysSince(diligence.dueDate!);
      const due = dayKey(diligence.dueDate!);
      const owner = diligence.owner ? `${diligence.owner.firstName} ${diligence.owner.lastName}` : "sans responsable";
      if (lateDays >= escalation.escalationDays) {
        const recipients = [...new Set([diligence.owner?.managerId, ...managers].filter((id): id is string => !!id))];
        if (recipients.length) {
          drafts.push({
            userIds: recipients,
            level: "CRITIQUE",
            category: "ESCALADE_DILIGENCE",
            title: `Escalade — diligence en retard de ${lateDays} jours : ${diligence.title}`,
            body: `${project.code} — responsable : ${owner}, échéance du ${due}.`,
            link: `${link}/diligences/${diligence.id}`,
            dedupeKey: `escalade-diligence:${diligence.id}:${due}:1`,
          });
        }
      }
      if (lateDays >= escalation.directionEscalationDays && project.directionId) {
        const direction = directors.filter((d) => d.directionId === project.directionId).map((d) => d.id);
        if (direction.length) {
          drafts.push({
            userIds: direction,
            level: "CRITIQUE",
            category: "ESCALADE_DIRECTION",
            title: `Escalade direction — diligence en retard de ${lateDays} jours : ${diligence.title}`,
            body: `${project.code} — ${project.name}. Responsable : ${owner}, échéance du ${due}.`,
            link: `${link}/diligences/${diligence.id}`,
            dedupeKey: `escalade-diligence:${diligence.id}:${due}:2`,
          });
        }
      }
      const recipients = [...new Set([diligence.ownerId, ...managers].filter((id): id is string => !!id))];
      if (recipients.length === 0) continue;
      drafts.push({
        userIds: recipients,
        level: "ALERTE",
        category: "DILIGENCE_RETARD",
        title: `Diligence en retard : ${diligence.title}`,
        body: `${project.code} — échéance du ${dayKey(diligence.dueDate!)}.`,
        link: `${link}/diligences`,
        dedupeKey: `diligence-retard:${diligence.id}:${dayKey(diligence.dueDate!)}`,
      });
    }

    // Risques critiques ouverts
    for (const risk of project.risks) {
      if (!isRiskOpen(risk.status)) continue;
      if (riskLevel(risk.probability, risk.impact).label !== "Critique") continue;
      const recipients = [...new Set([risk.ownerId, ...managers].filter((id): id is string => !!id))];
      if (recipients.length === 0) continue;
      drafts.push({
        userIds: recipients,
        level: "CRITIQUE",
        category: "RISQUE_CRITIQUE",
        title: `Risque critique : ${risk.title}`,
        body: `${project.code} — criticité ${risk.probability * risk.impact}.`,
        link: `${link}/risques`,
        dedupeKey: `risque-critique:${risk.id}:${risk.probability}x${risk.impact}`,
      });
    }

    // Budget au-delà du seuil
    const budget = budgetTotals(project.budgetLines);
    if (project.budgetLines.length > 0 && budget.consumptionRate >= settings.budgetThreshold && managers.length > 0) {
      drafts.push({
        userIds: managers,
        level: "ALERTE",
        category: "BUDGET_SEUIL",
        title: `Budget consommé à ${Math.round(budget.consumptionRate)} %`,
        body: `${project.code} — seuil d’alerte fixé à ${settings.budgetThreshold} %.`,
        link: `${link}/budget`,
        dedupeKey: `budget-seuil:${project.id}:${Math.floor(budget.consumptionRate / 5) * 5}`,
      });
    }

    // Projet proche de sa date de fin
    if (project.endDatePlanned && !project.endDateActual && project.endDatePlanned <= soon && team.length > 0) {
      drafts.push({
        userIds: managers.length ? managers : team,
        level: project.endDatePlanned < now ? "CRITIQUE" : "ALERTE",
        category: "PROJET_ECHEANCE",
        title:
          project.endDatePlanned < now
            ? `Projet en retard : ${project.name}`
            : `Fin de projet proche : ${project.name}`,
        body: `${project.code} — fin prévue le ${dayKey(project.endDatePlanned)}.`,
        link,
        dedupeKey: `projet-echeance:${project.id}:${dayKey(project.endDatePlanned)}`,
      });
    }
  }

  // Fiches de temps de la semaine écoulée non soumises
  const lastWeek = weekStartOf(new Date(now.getTime() - 7 * day));
  // Les externes ne saisissent pas de fiche de temps.
  const users = await db.user.findMany({
    where: { active: true, profile: { not: "EXTERNE" } },
    select: { id: true, managerId: true },
  });
  const sheets = await db.timesheet.findMany({ where: { weekStart: lastWeek } });
  for (const user of users) {
    const sheet = sheets.find((s) => s.userId === user.id);
    if (!sheet || sheet.status === "BROUILLON" || sheet.status === "REJETE") {
      drafts.push({
        userIds: [user.id],
        level: "ALERTE",
        category: "TEMPS_NON_SOUMIS",
        title: "Fiche de temps non soumise",
        body: `La semaine du ${weekKey(lastWeek)} n’a pas encore été soumise.`,
        link: `/temps?semaine=${weekKey(lastWeek)}`,
        dedupeKey: `temps-non-soumis:${user.id}:${weekKey(lastWeek)}`,
      });
    }
  }

  // Fiches en attente de validation
  const pending = await db.timesheet.findMany({
    where: { status: "SOUMIS" },
    include: { user: { select: { managerId: true, firstName: true, lastName: true } } },
  });
  for (const sheet of pending) {
    if (!sheet.user.managerId) continue;
    drafts.push({
      userIds: [sheet.user.managerId],
      level: "INFO",
      category: "TEMPS_A_VALIDER",
      title: `Fiche de temps à valider : ${sheet.user.firstName} ${sheet.user.lastName}`,
      body: `Semaine du ${weekKey(sheet.weekStart)}.`,
      link: "/temps/validation",
      dedupeKey: `temps-a-valider:${sheet.id}`,
    });
  }

  // Comptes externes dont l'accès prend fin dans les 14 jours (SF-02) : l'administration
  // décide de prolonger ou non ; l'intéressé est prévenu de la date.
  const horizon = new Date(dayKey(new Date(now.getTime() + 14 * day)));
  const expiring = await db.user.findMany({
    where: { profile: "EXTERNE", active: true, accessExpiresAt: { gte: new Date(dayKey(now)), lte: horizon } },
    include: { organization: true },
  });
  if (expiring.length) {
    const admins = await db.user.findMany({ where: { profile: "ADMIN", active: true }, select: { id: true } });
    for (const external of expiring) {
      const end = dayKey(external.accessExpiresAt!);
      drafts.push({
        userIds: admins.map((a) => a.id),
        level: "ALERTE",
        category: "COMPTE_EXTERNE_FIN",
        title: `Fin d’accès proche : ${external.firstName} ${external.lastName}`,
        body: `${external.organization?.name ?? "Organisme non renseigné"} — accès jusqu’au ${end}.`,
        link: `/admin/utilisateurs/${external.id}`,
        dedupeKey: `compte-externe-fin:${external.id}:${end}`,
      });
      drafts.push({
        userIds: [external.id],
        level: "INFO",
        category: "COMPTE_EXTERNE_FIN",
        title: "Votre accès prend bientôt fin",
        body: `Votre accès à SYNAP-SUIVI est ouvert jusqu’au ${end} inclus.`,
        dedupeKey: `compte-externe-fin-moi:${external.id}:${end}`,
      });
    }
  }

  let created = 0;
  for (const draft of drafts) {
    for (const userId of draft.userIds) {
      const result = await db.notification.createMany({
        data: [
          {
            userId,
            level: draft.level,
            category: draft.category,
            title: draft.title,
            body: draft.body ?? null,
            link: draft.link ?? null,
            dedupeKey: draft.dedupeKey,
          },
        ],
        skipDuplicates: true,
      });
      created += result.count;
    }
  }

  await setLastAlertScan(now);
  return { created, scanned: projects.length };
}

/** Relance l'analyse si la dernière date de plus de 30 minutes. */
export async function maybeRunAlertScan(now = new Date()) {
  const last = await getLastAlertScan();
  if (last && now.getTime() - last.getTime() < 30 * 60_000) return null;
  return runAlertScan(now);
}

export const NOTIFICATION_TONES: Record<NotificationLevel, "zinc" | "amber" | "red"> = {
  INFO: "zinc",
  ALERTE: "amber",
  CRITIQUE: "red",
};
