import { runNotificationCycle } from "@/lib/notify/engine";

const INTERVAL = 60_000;
type WorkerState = { timer?: NodeJS.Timeout; running: boolean };
const state = ((globalThis as { __synapNotificationWorker?: WorkerState }).__synapNotificationWorker ??= { running: false });

async function tick() {
  if (state.running) return;
  state.running = true;
  try {
    const result = await runNotificationCycle();
    if (result && (result.sent || result.failed || result.scan?.created)) {
      console.info(
        `[notifications] ${result.scan ? `analyse : ${result.scan.created} alerte(s) · ` : ""}` +
          `${result.sent} envoyé(s), ${result.failed} en échec, ${result.ignored} ignoré(s)`,
      );
    }
  } catch (error) {
    console.error("[notifications] cycle interrompu :", error);
  } finally {
    state.running = false;
  }
}

/** Moteur serveur (SF-03) : un cycle par minute, indépendant des connexions des utilisateurs. */
export function startNotificationWorker() {
  if (state.timer) return;
  state.timer = setInterval(tick, INTERVAL);
  state.timer.unref?.();
  setTimeout(tick, 15_000).unref?.();
  console.info("[notifications] moteur démarré (cycle d’une minute)");
}
