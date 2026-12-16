import type { ProjectBrief } from "@/lib/ai/project-brief";

/** Données exactes qui seraient (ou ont été) transmises au fournisseur d'IA. */
export function AiBriefView({ brief, open = false }: { brief: ProjectBrief; open?: boolean }) {
  return (
    <details open={open} className="card p-5">
      <summary className="cursor-pointer font-semibold text-brand-800">Données transmises ({brief.prompt.system.length + brief.prompt.user.length} caractères)</summary>
      <h3 className="mt-4 mb-1 text-sm font-medium">Consigne</h3>
      <pre className="rounded-lg bg-zinc-50 p-3 text-xs whitespace-pre-wrap">{brief.prompt.system}</pre>
      <h3 className="mt-4 mb-1 text-sm font-medium">Données du projet</h3>
      <pre className="max-h-[32rem] overflow-auto rounded-lg bg-zinc-50 p-3 text-xs">{JSON.stringify(brief.payload, null, 2)}</pre>
    </details>
  );
}
