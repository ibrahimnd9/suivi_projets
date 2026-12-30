import { db } from "@/lib/db";
import { getCurrentUser, recordAccessDenied } from "@/lib/auth/session";
import { isExternal } from "@/lib/auth/permissions";
import { readStoredFile } from "@/lib/storage";
import { recordAccess } from "@/lib/audit";

/**
 * Téléchargement de la preuve d'un livrable PTBA ou de la pièce d'un préalable (lot P2, REC-06).
 * Le PTBA est consultable par tout compte interne ; les comptes externes n'y ont pas accès.
 */
export async function GET(_: Request, { params }: RouteContext<"/api/ptba/preuves/[type]/[id]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autorisé", { status: 401 });
  const { type, id } = await params;

  const proof =
    type === "livrable"
      ? await db.ptbaDeliverable.findUnique({ where: { id }, include: { activity: { select: { id: true, code: true } } } })
      : type === "prealable"
        ? await db.ptbaPrerequisite.findUnique({ where: { id }, include: { activity: { select: { id: true, code: true } } } })
        : null;
  if (!proof?.storageKey || !proof.fileName) return new Response("Pièce introuvable", { status: 404 });
  if (isExternal(user)) {
    await recordAccessDenied(user, "Téléchargement hors périmètre", `pièce PTBA ${proof.fileName}`);
    return new Response("Accès refusé", { status: 403 });
  }

  try {
    const content = await readStoredFile(proof.storageKey);
    await recordAccess({
      actor: user,
      action: "DOWNLOAD",
      entity: "Activité PTBA",
      entityId: proof.activity.id,
      entityLabel: `${proof.activity.code} — ${proof.fileName}`,
      detail: type === "livrable" ? "preuve de livrable" : "pièce de préalable",
      dedupeMinutes: 2,
    });
    return new Response(new Uint8Array(content), {
      headers: {
        "Content-Type": proof.mimeType || "application/octet-stream",
        "Content-Length": String(content.length),
        "Content-Disposition": `attachment; filename="${proof.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response("Fichier absent du stockage", { status: 410 });
  }
}
