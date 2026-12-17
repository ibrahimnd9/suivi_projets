"use client";

import { useRef, useState, useTransition, type DragEvent, type PointerEvent, type ReactNode } from "react";
import type { FormState } from "@/components/ui";

type Reorder = (parentId: string | null, orderedIds: string[]) => Promise<FormState>;

/**
 * Corps de tableau réordonnable par glisser-déposer (SF-05).
 *
 * Les lignes, rendues côté serveur, portent `data-id` et `data-parent`. Le glissement part de la
 * poignée (`data-drag-handle`) pour ne pas gêner les champs et menus de la ligne, et une ligne ne
 * se dépose que parmi ses frères : changer de rattachement passe par le formulaire de l'élément.
 * Les boutons ↑/↓ de chaque ligne offrent la même fonction au clavier.
 */
export function ReorderableBody({ children, reorder }: { children: ReactNode; reorder: Reorder }) {
  const body = useRef<HTMLTableSectionElement>(null);
  const dragged = useRef<{ id: string; parent: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const rowOf = (target: EventTarget | null) => (target as HTMLElement | null)?.closest<HTMLTableRowElement>("tr[data-id]");
  const clearMarks = () =>
    body.current?.querySelectorAll("tr[data-drop]").forEach((row) => row.removeAttribute("data-drop"));

  const onPointerDown = (event: PointerEvent) => {
    const row = rowOf(event.target);
    if (row && (event.target as HTMLElement).closest("[data-drag-handle]")) row.draggable = true;
  };

  const onDragStart = (event: DragEvent) => {
    const row = rowOf(event.target);
    if (!row?.draggable) return;
    dragged.current = { id: row.dataset.id!, parent: row.dataset.parent ?? "" };
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", row.dataset.id!);
    row.dataset.dragging = "true";
  };

  const position = (event: DragEvent, row: HTMLElement) => {
    const box = row.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? "before" : "after";
  };

  const onDragOver = (event: DragEvent) => {
    const row = rowOf(event.target);
    const source = dragged.current;
    if (!row || !source || row.dataset.parent !== source.parent || row.dataset.id === source.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    clearMarks();
    row.dataset.drop = position(event, row);
  };

  const onDrop = (event: DragEvent) => {
    const row = rowOf(event.target);
    const source = dragged.current;
    clearMarks();
    if (!row || !source || row.dataset.parent !== source.parent || row.dataset.id === source.id) return;
    event.preventDefault();
    const siblings = [...body.current!.querySelectorAll<HTMLTableRowElement>("tr[data-id]")]
      .filter((r) => (r.dataset.parent ?? "") === source.parent)
      .map((r) => r.dataset.id!)
      .filter((id) => id !== source.id);
    const at = siblings.indexOf(row.dataset.id!) + (position(event, row) === "after" ? 1 : 0);
    siblings.splice(at, 0, source.id);
    setError(null);
    startTransition(async () => {
      const result = await reorder(source.parent || null, siblings);
      if (result?.error) setError(result.error);
    });
  };

  const onDragEnd = (event: DragEvent) => {
    const row = rowOf(event.target);
    if (row) {
      row.draggable = false;
      delete row.dataset.dragging;
    }
    dragged.current = null;
    clearMarks();
  };

  return (
    <tbody
      ref={body}
      onPointerDown={onPointerDown}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      aria-busy={pending}
      className={`reorderable ${pending ? "opacity-60" : ""}`}
    >
      {error && (
        <tr>
          <td colSpan={99} className="bg-red-50 text-sm text-red-700" role="alert">
            {error}
          </td>
        </tr>
      )}
      {children}
    </tbody>
  );
}
