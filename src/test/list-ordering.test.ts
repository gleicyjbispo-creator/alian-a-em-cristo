import { describe, expect, it } from "vitest";
import { alphabeticallyNumbered, byDueDate } from "@/lib/list-ordering";

describe("organização das listas", () => {
  it("numera alfabeticamente sem modificar os números permanentes", () => {
    const members = [
      { id: "1", full_name: "Zélia Teste", member_number: 1 },
      { id: "2", full_name: "Á Ana Exemplo", member_number: 15 },
      { id: "3", full_name: "Bruno Fictício", member_number: 2 },
    ];
    expect(alphabeticallyNumbered(members).map(m => [m.full_name, m.display_number, m.member_number])).toEqual([
      ["Á Ana Exemplo", 1, 15], ["Bruno Fictício", 2, 2], ["Zélia Teste", 3, 1],
    ]);
    expect(members[0]?.member_number).toBe(1);
  });

  const entries = [
    { id: "late", due_date: "2026-12-30", entry_date: "2026-12-01" },
    { id: "none", due_date: null, entry_date: "2026-12-02" },
    { id: "early", due_date: "2026-12-05", entry_date: "2026-12-03" },
  ];
  it("mostra os vencimentos mais próximos primeiro, sem vencimento no fim", () => {
    expect(byDueDate(entries).map(e => e.id)).toEqual(["early", "late", "none"]);
  });
  it("permite à tesoureira escolher vencimento decrescente", () => {
    expect(byDueDate(entries, "desc").map(e => e.id)).toEqual(["late", "early", "none"]);
  });
  it("reorganiza a lista quando o vencimento da despesa é editado", () => {
    const edited = entries.map(e => e.id === "late" ? { ...e, due_date: "2026-12-04" } : e);
    expect(byDueDate(edited).map(e => e.id)).toEqual(["late", "early", "none"]);
  });
});