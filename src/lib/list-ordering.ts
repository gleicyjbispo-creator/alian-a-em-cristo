/** Numeração de exibição: nunca altera o número permanente do cadastro. */
export function alphabeticallyNumbered<T extends { id: string; full_name: string }>(members: T[]) {
  return [...members]
    .sort((a, b) => a.full_name.trim().localeCompare(b.full_name.trim(), "pt-BR", { sensitivity: "base" }) || a.id.localeCompare(b.id))
    .map((member, index) => ({ ...member, display_number: index + 1 }));
}

export type DueOrder = "asc" | "desc";

/** Sem vencimento fica no fim; empates usam data do lançamento e identificador. */
export function byDueDate<T extends { id: string; due_date: string | null; entry_date: string }>(entries: T[], order: DueOrder = "asc"): T[] {
  return [...entries].sort((a, b) => {
    if (Boolean(a.due_date) !== Boolean(b.due_date)) return a.due_date ? -1 : 1;
    const dates = (a.due_date ?? a.entry_date).localeCompare(b.due_date ?? b.entry_date);
    return (order === "asc" ? dates : -dates) || a.entry_date.localeCompare(b.entry_date) || a.id.localeCompare(b.id);
  });
}