"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";
import { contextHelpHref } from "@/lib/help/guides";

/** Bouton « ? » : ouvre la partie du guide qui correspond à l'écran affiché (SF-14). */
export function HelpButton({ external }: { external: boolean }) {
  const pathname = usePathname();
  if (pathname.startsWith("/aide") || pathname === "/charte") return null;
  return (
    <Link
      href={contextHelpHref(pathname, external)}
      aria-label="Aide sur cet écran"
      title="Aide sur cet écran"
      className="fixed right-5 bottom-5 z-30 flex size-11 items-center justify-center rounded-full bg-brand-700 text-white shadow-lg hover:bg-brand-800 print:hidden"
    >
      <CircleHelp className="size-6" />
    </Link>
  );
}
