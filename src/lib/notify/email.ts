import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Courriel par le serveur SMTP de l'organisation (SF-03). Les paramètres, mot de passe
 * compris, viennent de la configuration du serveur : rien n'est stocké en base.
 */
export function smtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT || 587);
  return {
    host,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    user: process.env.SMTP_USER?.trim() || null,
    from: process.env.SMTP_FROM?.trim() || `SYNAP-SUIVI <no-reply@${host}>`,
  };
}

let transporter: Transporter | null = null;
let transporterKey = "";

function getTransporter() {
  const config = smtpConfig();
  if (!config) throw new Error("Le courriel n’est pas configuré (SMTP_HOST absent).");
  const key = JSON.stringify(config);
  if (!transporter || key !== transporterKey) {
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: config.user ? { user: config.user, pass: process.env.SMTP_PASSWORD ?? "" } : undefined,
      // Un serveur interne peut présenter un certificat d'autorité interne : à autoriser explicitement
      tls: process.env.SMTP_TLS_REJECT_UNAUTHORIZED === "false" ? { rejectUnauthorized: false } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 30_000,
    });
    transporterKey = key;
  }
  return { transporter, from: config.from };
}

/** Adresse publique de l'application, pour les liens des messages. */
export const appUrl = () => (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
export const absoluteLink = (link: string | null | undefined) => (link ? `${appUrl()}${link.startsWith("/") ? link : `/${link}`}` : appUrl());

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const LEVEL_COLORS = { INFO: "#52525b", ALERTE: "#b45309", CRITIQUE: "#b91c1c" } as const;
const LEVEL_LABELS = { INFO: "Information", ALERTE: "Alerte", CRITIQUE: "Critique" } as const;

export type MailItem = { level: keyof typeof LEVEL_COLORS; title: string; body: string | null; link: string | null };

function itemHtml(item: MailItem) {
  return `<tr><td style="padding:12px 0;border-bottom:1px solid #e4e4e7">
<span style="font-size:11px;font-weight:600;text-transform:uppercase;color:${LEVEL_COLORS[item.level]}">${LEVEL_LABELS[item.level]}</span>
<div style="font-size:15px;font-weight:600;color:#18181b;margin:2px 0">${escapeHtml(item.title)}</div>
${item.body ? `<div style="font-size:14px;color:#3f3f46">${escapeHtml(item.body)}</div>` : ""}
<a href="${escapeHtml(absoluteLink(item.link))}" style="font-size:13px;color:#4c1d95">Ouvrir dans SYNAP-SUIVI</a>
</td></tr>`;
}

function layout(heading: string, rows: string, footer: string) {
  return `<!DOCTYPE html><html lang="fr"><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;padding:24px">
<tr><td style="font-size:13px;font-weight:700;color:#4c1d95;letter-spacing:.04em">SYNAP-SUIVI</td></tr>
<tr><td style="font-size:18px;font-weight:600;color:#18181b;padding:8px 0 4px">${escapeHtml(heading)}</td></tr>
${rows}
<tr><td style="font-size:12px;color:#71717a;padding-top:16px">${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

const FOOTER = "Message automatique. Vous pouvez choisir les alertes reçues par courriel dans « Mon compte ».";

export function renderNotification(item: MailItem) {
  const subject = `[SYNAP-SUIVI] ${item.level === "CRITIQUE" ? "Critique — " : ""}${item.title}`;
  const text = [item.title, item.body, `Ouvrir : ${absoluteLink(item.link)}`, "", FOOTER].filter((l) => l !== null).join("\n");
  return { subject, text, html: layout(item.title, itemHtml(item), FOOTER) };
}

export function renderDigest(items: MailItem[]) {
  const subject = `[SYNAP-SUIVI] Récapitulatif : ${items.length} notification${items.length > 1 ? "s" : ""}`;
  const text = [
    `Vos notifications depuis le dernier récapitulatif (${items.length}) :`,
    "",
    ...items.flatMap((i) => [`• ${i.title}`, ...(i.body ? [`  ${i.body}`] : []), `  ${absoluteLink(i.link)}`]),
    "",
    FOOTER,
  ].join("\n");
  return { subject, text, html: layout(`Récapitulatif : ${items.length} notification${items.length > 1 ? "s" : ""}`, items.map(itemHtml).join(""), FOOTER) };
}

export async function sendMail(to: string, message: { subject: string; text: string; html: string }) {
  const { transporter, from } = getTransporter();
  const info = await transporter.sendMail({ from, to, subject: message.subject, text: message.text, html: message.html });
  if (info.rejected?.length) throw new Error(`Adresse refusée par le serveur : ${info.rejected.join(", ")}`);
  return info.messageId;
}
