import "server-only";
import { db } from "@/lib/db";

/** Pondérations du score de santé (total attendu : 100). */
export type HealthWeights = {
  planning: number;
  budget: number;
  progress: number;
  risks: number;
  kpi: number;
  resources: number;
};

/** Seuils déclenchant les alertes automatiques. */
export type AlertSettings = {
  /** Jours avant échéance pour prévenir (jalons, tâches, diligences) */
  dueSoonDays: number;
  /** Taux de consommation budgétaire déclenchant une alerte (%) */
  budgetThreshold: number;
  /** Score en dessous duquel un projet passe en rouge */
  redBelow: number;
  /** Score au-dessus duquel un projet est vert */
  greenFrom: number;
};

export const DEFAULT_WEIGHTS: HealthWeights = {
  planning: 25,
  budget: 20,
  progress: 25,
  risks: 15,
  kpi: 10,
  resources: 5,
};

export const DEFAULT_ALERTS: AlertSettings = {
  dueSoonDays: 7,
  budgetThreshold: 90,
  redBelow: 50,
  greenFrom: 75,
};

export const WEIGHT_LABELS: Record<keyof HealthWeights, string> = {
  planning: "Planning",
  budget: "Budget",
  progress: "Avancement",
  risks: "Risques",
  kpi: "Indicateurs",
  resources: "Ressources",
};

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await db.appSetting.findUnique({ where: { key } });
  if (!row) return fallback;
  return { ...fallback, ...(row.value as Partial<T>) };
}

/** Envois et escalades (SF-03). */
export type NotificationSettings = {
  /** Diligence en retard depuis N jours : N+1 du responsable et chef de projet prévenus */
  escalationDays: number;
  /** Retard de N jours : la direction porteuse du projet est prévenue */
  directionEscalationDays: number;
  /** Validation en attente depuis N jours : relance du validateur ; 2 N : chef de projet */
  validationReminderDays: number;
  /** Jalon dépassé depuis N jours : commanditaire prévenu */
  milestoneEscalationDays: number;
  /** Heure locale du récapitulatif quotidien des informations */
  digestHour: number;
  digestMinute: number;
  /** Intervalle d'analyse automatique des alertes (minutes) */
  scanIntervalMinutes: number;
};

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  escalationDays: 7,
  directionEscalationDays: 14,
  validationReminderDays: 5,
  milestoneEscalationDays: 7,
  digestHour: 7,
  digestMinute: 30,
  scanIntervalMinutes: 15,
};

export const NOTIFICATION_SETTING_LABELS: Record<keyof NotificationSettings, string> = {
  escalationDays: "Escalade d’une diligence en retard (jours)",
  directionEscalationDays: "Escalade à la direction (jours de retard)",
  validationReminderDays: "Relance d’une validation en attente (jours)",
  milestoneEscalationDays: "Escalade d’un jalon dépassé (jours)",
  digestHour: "Heure du récapitulatif",
  digestMinute: "Minute du récapitulatif",
  scanIntervalMinutes: "Intervalle d’analyse (minutes)",
};

export const getNotificationSettings = () =>
  readSetting<NotificationSettings>("notificationSettings", DEFAULT_NOTIFICATION_SETTINGS);

export const getHealthWeights = () => readSetting<HealthWeights>("healthWeights", DEFAULT_WEIGHTS);
export const getAlertSettings = () => readSetting<AlertSettings>("alertSettings", DEFAULT_ALERTS);

export async function saveSetting(key: string, value: Record<string, number>) {
  await db.appSetting.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });
}

/** Date de la dernière analyse des alertes. */
export async function getLastAlertScan(): Promise<Date | null> {
  const row = await db.appSetting.findUnique({ where: { key: "lastAlertScan" } });
  const value = row?.value as { at?: string } | undefined;
  return value?.at ? new Date(value.at) : null;
}

export async function setLastAlertScan(at: Date) {
  await db.appSetting.upsert({
    where: { key: "lastAlertScan" },
    update: { value: { at: at.toISOString() } },
    create: { key: "lastAlertScan", value: { at: at.toISOString() } },
  });
}

/** Dernière purge du journal (une par jour suffit). */
export async function getLastAuditPurge(): Promise<Date | null> {
  const row = await db.appSetting.findUnique({ where: { key: "lastAuditPurge" } });
  const value = row?.value as { at?: string } | undefined;
  return value?.at ? new Date(value.at) : null;
}

export async function setLastAuditPurge(at: Date) {
  await db.appSetting.upsert({
    where: { key: "lastAuditPurge" },
    update: { value: { at: at.toISOString() } },
    create: { key: "lastAuditPurge", value: { at: at.toISOString() } },
  });
}
