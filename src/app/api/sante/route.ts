import { db } from "@/lib/db";

/**
 * Sonde de disponibilité pour le conteneur, le proxy HTTPS ou la supervision : répond 200
 * quand l'application et la base répondent, 503 sinon. Publique, elle ne révèle rien d'autre.
 */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ statut: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ statut: "indisponible" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
