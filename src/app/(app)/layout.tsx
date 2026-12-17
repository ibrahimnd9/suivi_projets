import Link from "next/link";
import { LogOut, Menu, Search, UserRound } from "lucide-react";
import { requireUser, displayName } from "@/lib/auth/session";
import { can, isExternal, PROFILE_LABELS } from "@/lib/auth/permissions";
import { logout } from "@/app/login/actions";
import { SidebarNav, type NavSection } from "@/components/sidebar-nav";
import { db } from "@/lib/db";
import { HelpButton } from "@/components/help-button";

/** Barre de recherche globale (SF-12), présente sur toutes les pages. */
function SearchBox() {
  return (
    <form action="/recherche" role="search" className="relative px-4 pb-3">
      <Search className="pointer-events-none absolute top-2.5 left-7 size-4 text-brand-200" aria-hidden />
      <input
        name="q"
        type="search"
        placeholder="Rechercher…"
        aria-label="Recherche globale"
        maxLength={100}
        className="w-full rounded-lg border border-white/10 bg-white/10 py-2 pr-3 pl-9 text-sm text-white placeholder:text-brand-200 focus:bg-white/15 focus:outline-none"
      />
    </form>
  );
}

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser({ allowPendingPassword: true, allowExternal: true });

  const external = isExternal(user);
  // Menu réduit pour un externe : seules ces pages lui sont ouvertes (SF-02).
  const internalItems: NavSection["items"] = [
    { href: "/", label: "Accueil", icon: "home" },
    { href: "/mes-actions", label: "Mes actions", icon: "actions" },
    { href: "/strategie", label: "Stratégie", icon: "strategy" },
    { href: "/ptba", label: "PTBA", icon: "ptba" },
    { href: "/portefeuille", label: "Portefeuille", icon: "portfolio" },
    { href: "/temps", label: "Ma fiche de temps", icon: "timesheet" },
    { href: "/tableau-de-bord", label: "Tableau de bord", icon: "dashboard" },
    { href: "/calendrier", label: "Calendrier", icon: "calendar" },
    { href: "/rapports", label: "Rapports & exports", icon: "reports" },
  ];
  const sections: NavSection[] = [
    {
      items: external
        ? [
            { href: "/mes-actions", label: "Mes actions", icon: "actions" },
            { href: "/aide", label: "Aide", icon: "help" },
          ]
        : [...internalItems, { href: "/aide", label: "Aide et formation", icon: "help" }],
    },
  ];

  const unread = await db.notification.count({ where: { userId: user.id, readAt: null } });
  sections[0].items.push({ href: "/notifications", label: "Notifications", icon: "bell", badge: unread || undefined });

  // Validation des temps : visible pour les valideurs (N+1) et l'administrateur
  const reportCount = external ? 0 : await db.user.count({ where: { managerId: user.id, active: true } });
  if (reportCount > 0 || user.profile === "ADMIN") {
    sections[0].items.push({ href: "/temps/validation", label: "Validation des temps", icon: "validate" });
  }

  const admin: NavSection = { title: "Administration", items: [] };
  if (can(user.profile, "admin.users")) admin.items.push({ href: "/admin/utilisateurs", label: "Utilisateurs", icon: "users" });
  if (can(user.profile, "admin.organisation")) admin.items.push({ href: "/admin/organisation", label: "Directions & pôles", icon: "organisation" });
  if (can(user.profile, "admin.organisation")) admin.items.push({ href: "/admin/organismes", label: "Organismes partenaires", icon: "partners" });
  if (can(user.profile, "admin.organisation")) admin.items.push({ href: "/admin/equipes", label: "Équipes et comités", icon: "teams" });
  if (can(user.profile, "admin.referentiels")) admin.items.push({ href: "/admin/referentiels", label: "Référentiels", icon: "referentiels" });
  if (can(user.profile, "admin.customFields")) admin.items.push({ href: "/admin/rubriques", label: "Rubriques", icon: "fields" });
  if (can(user.profile, "admin.users")) admin.items.push({ href: "/admin/import", label: "Import de données", icon: "import" });
  if (can(user.profile, "admin.users")) admin.items.push({ href: "/admin/acces", label: "Revue des accès", icon: "review" });
  if (can(user.profile, "admin.users")) admin.items.push({ href: "/admin/charte", label: "Charte d’utilisation", icon: "charter" });
  if (can(user.profile, "admin.referentiels")) admin.items.push({ href: "/admin/parametres", label: "Paramètres", icon: "settings" });
  if (can(user.profile, "admin.referentiels")) admin.items.push({ href: "/admin/notifications", label: "Notifications et envois", icon: "send" });
  if (can(user.profile, "admin.audit")) admin.items.push({ href: "/admin/journal", label: "Journal", icon: "audit" });
  if (can(user.profile, "admin.audit") || can(user.profile, "admin.users"))
    admin.items.push({ href: "/admin/droits", label: "Matrice des droits", icon: "rights" });
  if (can(user.profile, "admin.referentiels")) admin.items.push({ href: "/admin/ia", label: "Assistant IA", icon: "ai" });
  if (can(user.profile, "admin.referentiels")) admin.items.push({ href: "/admin/supervision", label: "Santé de la plateforme", icon: "health" });
  if (admin.items.length) sections.push(admin);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-brand-800 md:flex print:hidden">
        <Link href="/" className="block px-6 pt-6 pb-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/synap-suivi-logo-blanc.svg" alt="SYNAP-SUIVI" className="w-full" />
        </Link>
        <SearchBox />
        <SidebarNav sections={sections} />
        <div className="border-t border-white/10 p-3">
          <Link href="/compte" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-brand-100 hover:bg-white/10">
            <UserRound className="size-4 shrink-0" />
            <span className="min-w-0">
              <span className="block truncate font-semibold text-white">{displayName(user)}</span>
              <span className="block truncate text-xs text-brand-200">
                {external && user.organization
                  ? (user.organization.acronym ?? user.organization.name)
                  : PROFILE_LABELS[user.profile]}
              </span>
            </span>
          </Link>
          <form action={logout}>
            <button className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-brand-100 hover:bg-white/10">
              <LogOut className="size-4" /> Se déconnecter
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barre compacte pour mobile */}
        <details className="relative bg-brand-800 md:hidden print:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/synap-suivi-logo-blanc.svg" alt="SYNAP-SUIVI" className="h-7" />
            <Menu className="size-6 text-brand-100" aria-label="Menu" />
          </summary>
          <div className="absolute inset-x-0 z-20 bg-brand-800 pt-3 pb-3 shadow-lg">
            <SearchBox />
            <SidebarNav sections={sections} />
            <div className="flex gap-2 px-6">
              <Link href="/compte" className="btn btn-secondary flex-1">Mon compte</Link>
              <form action={logout} className="flex-1">
                <button className="btn btn-secondary w-full">
                  <LogOut className="size-4" /> Déconnexion
                </button>
              </form>
            </div>
          </div>
        </details>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8 print:max-w-none print:p-0">{children}</main>
        <HelpButton external={external} />
      </div>
    </div>
  );
}
