import { db } from "@/lib/db";
import { getCurrentUser, recordAccessDenied } from "@/lib/auth/session";
import { canViewProject, isExternal } from "@/lib/auth/permissions";
import { externalDocumentWhere } from "@/lib/external";
import { readStoredFile } from "@/lib/storage";
import { recordAccess } from "@/lib/audit";

/** Téléchargement d'un document, réservé aux personnes autorisées sur le projet. */
export async function GET(_: Request, { params }: RouteContext<"/api/documents/[id]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Non autorisé", { status: 401 });

  const { id } = await params;
  const document = await db.document.findUnique({
    where: { id },
    include: { project: { include: { members: true } } },
  });
  if (!document) return new Response("Document introuvable", { status: 404 });
  // Un externe ne télécharge que les pièces de son périmètre (SF-02).
  const allowed = isExternal(user)
    ? (await db.document.count({ where: { id, ...externalDocumentWhere(user.id) } })) > 0
    : canViewProject(user, document.project);
  if (!allowed) {
    await recordAccessDenied(user, "Téléchargement hors périmètre", `document ${document.fileName}`);
    return new Response("Accès refusé", { status: 403 });
  }

  try {
    const content = await readStoredFile(document.storageKey);
    // Traçabilité (SF-13) : un double clic ou une reprise de téléchargement ne crée pas de doublon.
    await recordAccess({
      actor: user,
      action: "DOWNLOAD",
      entity: "Document",
      entityId: document.id,
      entityLabel: `${document.project.code} — ${document.fileName}`,
      detail: `version ${document.version}`,
      dedupeMinutes: 2,
    });
    return new Response(new Uint8Array(content), {
      headers: {
        "Content-Type": document.mimeType,
        "Content-Length": String(content.length),
        "Content-Disposition": `attachment; filename="${document.fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch {
    return new Response("Fichier absent du stockage", { status: 410 });
  }
}
