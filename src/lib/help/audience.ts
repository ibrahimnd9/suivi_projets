import "server-only";
import { db } from "@/lib/db";
import { isExternal } from "@/lib/auth/permissions";
import { GUIDES, type Guide } from "@/lib/help/guides";

type Viewer = { id: string; profile: "ADMIN" | "DIRECTION" | "MANAGER" | "UTILISATEUR" | "EXTERNE" };

/** Guides accessibles à la personne, et ceux qui lui sont recommandés d'après son profil et ses rôles. */
export async function guidesFor(user: Viewer) {
  if (isExternal(user)) {
    const guides = GUIDES.filter((g) => g.audience === "externe");
    return { guides, recommended: new Set(guides.map((g) => g.slug)) };
  }
  const [leads, reports, validations] = await Promise.all([
    db.project.count({
      where: {
        OR: [
          { leadId: user.id },
          { ownerId: user.id },
          { members: { some: { userId: user.id, role: { in: ["CHEF_DE_PROJET", "RESPONSABLE"] } } } },
        ],
      },
    }),
    db.user.count({ where: { managerId: user.id, active: true } }),
    db.diligence.count({ where: { OR: [{ validatorId: user.id }, { validatorTeam: { members: { some: { userId: user.id } } } }] } }),
  ]);
  const roles = new Set<Guide["for"][number]>(["tous", "agent"]);
  if (leads) roles.add("chef");
  if (reports || validations) roles.add("valideur");
  if (user.profile === "DIRECTION" || user.profile === "MANAGER") roles.add("direction");
  if (user.profile === "ADMIN") roles.add("admin");
  const guides = GUIDES.filter((g) => g.audience === "interne" && (g.slug !== "administrateur" || user.profile === "ADMIN"));
  const recommended = new Set(guides.filter((g) => g.for.some((r) => roles.has(r))).map((g) => g.slug));
  return { guides, recommended };
}
