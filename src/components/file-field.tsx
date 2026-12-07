"use client";

import { useRef, useState } from "react";

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
};

/**
 * Champ fichier avec contrôle immédiat de la taille et de l'extension.
 * Le message est posé sur le champ lui-même : le navigateur bloque l'envoi
 * tant qu'il n'est pas levé, ce qui évite un aller-retour serveur inutile.
 */
export function FileField({
  name = "file",
  required = false,
  maxBytes,
  extensions,
}: {
  name?: string;
  required?: boolean;
  maxBytes: number;
  extensions: string[];
}) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);

  const check = () => {
    const file = input.current?.files?.[0] ?? null;
    setChosen(file ? `${file.name} — ${formatSize(file.size)}` : null);
    let message = "";
    if (file) {
      const extension = `.${file.name.split(".").pop()?.toLowerCase() ?? ""}`;
      if (file.size === 0) {
        message = "Ce fichier est vide.";
      } else if (file.size > maxBytes) {
        message = `Fichier trop volumineux : ${formatSize(file.size)} pour un maximum de ${formatSize(maxBytes)}.`;
      } else if (!extensions.includes(extension)) {
        message = `Format non autorisé (${extension}). Formats acceptés : ${extensions.join(", ")}.`;
      }
    }
    setProblem(message || null);
    input.current?.setCustomValidity(message);
  };

  return (
    <div>
      <input
        ref={input}
        name={name}
        type="file"
        required={required}
        accept={extensions.join(",")}
        onChange={check}
        className="input py-1.5"
      />
      {problem ? (
        <p className="mt-1 text-sm font-medium text-red-600">{problem}</p>
      ) : (
        chosen && <p className="mt-1 text-sm text-zinc-500">{chosen}</p>
      )}
    </div>
  );
}
