import "server-only";
import { absoluteLink } from "@/lib/notify/email";

/**
 * Publication dans un canal Teams par un flux « Workflows » (« Publier dans un canal lorsqu'une
 * requête webhook est reçue ») : carte adaptative, sans inscription d'application (SF-03, option A).
 */
export function teamsCard(item: { level: "INFO" | "ALERTE" | "CRITIQUE"; title: string; body: string | null; link: string | null; escalation?: boolean }) {
  const label = item.escalation ? "Escalade" : item.level === "CRITIQUE" ? "Critique" : item.level === "ALERTE" ? "Alerte" : "Information";
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: `SYNAP-SUIVI · ${label}`, size: "Small", weight: "Bolder", color: item.level === "INFO" ? "Default" : "Attention" },
            { type: "TextBlock", text: item.title, size: "Medium", weight: "Bolder", wrap: true },
            ...(item.body ? [{ type: "TextBlock", text: item.body, wrap: true }] : []),
          ],
          actions: [{ type: "Action.OpenUrl", title: "Ouvrir dans SYNAP-SUIVI", url: absoluteLink(item.link) }],
        },
      },
    ],
  };
}

/** Lien accepté : HTTPS (HTTP local toléré hors production, pour les essais). */
export function webhookUrlError(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Lien invalide.";
  }
  if (url.protocol === "https:") return null;
  if (process.env.NODE_ENV !== "production" && url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)) return null;
  return "Le lien de publication doit commencer par https://.";
}

/** Masque la signature du lien : seul le début de l'adresse reste lisible. */
export const maskWebhook = (raw: string) => {
  try {
    const url = new URL(raw);
    return `${url.origin}${url.pathname.slice(0, 24)}…`;
  } catch {
    return "…";
  }
};

export async function postToTeams(webhookUrl: string, payload: unknown) {
  const error = webhookUrlError(webhookUrl);
  if (error) throw new Error(error);
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 200);
    throw new Error(`Teams a répondu ${response.status}${detail ? ` : ${detail}` : ""}`);
  }
}
