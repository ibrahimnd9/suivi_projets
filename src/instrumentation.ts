/** Démarre le moteur de notification avec le serveur (SF-03). NOTIFICATIONS_WORKER=false le coupe. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NOTIFICATIONS_WORKER === "false") return;
  const { startNotificationWorker } = await import("./lib/notify/worker");
  startNotificationWorker();
}
