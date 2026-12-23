import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, Download, Loader2, Plus, Search, Pencil, Ban, Wallet, X, ShieldAlert, Paperclip, FileUp } from "lucide-react";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { BrandMark, BrandName } from "@/components/app/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Entry = {
  id: string;
  entry_type: "dizimo" | "oferta" | "despesa";
  amount_cents: number;
  entry_date: string;
  payment_method: "pix" | "dinheiro" | "transferencia" | "outro";
  member_id: string | null;
  notes: string | null;
  category: string | null;
  is_cancelled: boolean;
  cancelled_at: string | null;
  receipt_path: string | null;
  is_paid: boolean;
  due_date: string | null;
  paid_at: string | null;
};
type CashEntry = Pick<Entry, "entry_type" | "amount_cents" | "entry_date" | "is_cancelled" | "is_paid" | "paid_at">;
type CashSummary = { received: number; paid: number };

function summarizeCash(entries: readonly CashEntry[], today: string, initial: CashSummary = { received: 0, paid: 0 }): CashSummary {
  return entries.reduce((total, entry) => {
    if (entry.is_cancelled) return total;
    if (entry.entry_type === "despesa") {
      if (entry.is_paid && (entry.paid_at ?? entry.entry_date) <= today) total.paid += entry.amount_cents;
    } else if (entry.entry_date <= today) {
      total.received += entry.amount_cents;
    }
    return total;
  }, { ...initial });
}

// Consulta todo o histórico no mesmo banco, sem depender dos filtros da tabela.
async function fetchCashSummary(): Promise<CashSummary | null> {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const pageSize = 500;
  let summary: CashSummary = { received: 0, paid: 0 };
  let offset = 0;
  while (true) {
    const { data, error, count } = await supabase.from("financial_entries")
      .select("entry_type, amount_cents, entry_date, is_cancelled, is_paid, paid_at", { count: "exact" })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error || !data || count === null) return null;
    summary = summarizeCash(data, today, summary);
    offset += data.length;
    if (offset >= count) return summary;
    if (!data.length) return null;
  }
}

type DueOrder = "asc" | "desc";

// Ordena somente as despesas, preservando a posição relativa das entradas.
function sortExpensesByDueDate<T extends Pick<Entry, "entry_type" | "due_date">>(entries: readonly T[], order: DueOrder): T[] {
  const expenses = entries.filter((entry) => entry.entry_type === "despesa").sort((a, b) => {
    if (!a.due_date) return b.due_date ? 1 : 0;
    if (!b.due_date) return -1;
    return order === "asc"
      ? a.due_date.localeCompare(b.due_date)
      : b.due_date.localeCompare(a.due_date);
  });
  let index = 0;
  return entries.map((entry) => entry.entry_type === "despesa" ? expenses[index++]! : entry);
}

type MemberOption = { id: string; full_name: string };
type EntryForm = { entry_type: Entry["entry_type"]; amount: string; entry_date: string; payment_method: Entry["payment_method"]; member_id: string; notes: string; category: string; is_paid: boolean; due_date: string; paid_at: string };
const blank: EntryForm = { entry_type: "dizimo", amount: "", entry_date: new Date().toLocaleDateString("en-CA"), payment_method: "pix", member_id: "", notes: "", category: "", is_paid: false, due_date: "", paid_at: "" };
const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const paymentLabels = { pix: "Pix", dinheiro: "Dinheiro", transferencia: "Transferência", outro: "Outro" };
const expenseCategories = ["Aluguel", "Água e luz", "Internet", "Alimentação", "Manutenção", "Eventos", "Missões", "Materiais", "Transporte", "Outros"];

function brl(cents: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}
function toCents(value: string) {
  const raw = value.trim();
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}
function csvCell(value: string | number) {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export const Route = createFileRoute("/financeiro")({
  head: () => ({ meta: [{ title: "Tesouraria · MARC" }] }),
  component: FinancePage,
});

function FinancePage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState("loading");
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const rpc = supabase.rpc.bind(supabase) as unknown as (name: string, args?: Record<string, unknown>) => Promise<{data: unknown; error: unknown}>;
  useEffect(() => {
    let active = true;
    void (async () => {
      const {data} = await supabase.auth.getSession();
      if (!data.session) { await navigate({to:"/auth",replace:true}); return; }
      const result = await rpc("treasury_pin_status");
      if (active) setStatus(result.error ? "error" : String(result.data));
    })();
    const {data: listener} = supabase.auth.onAuthStateChange((event) => { if(event === "SIGNED_OUT") { setUnlocked(false); setStatus("denied"); } });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [navigate]);
  useEffect(() => {
    if (!unlocked) return;
    const timer = window.setInterval(async () => {
      const result = await rpc("treasury_pin_allowed");
      if (result.error || result.data !== true) { setUnlocked(false); setStatus("locked"); }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [unlocked]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "setup" && pin !== confirmPin) { toast.error("Os códigos não coincidem."); return; }
    setBusy(true);
    try {
      const result = await rpc("treasury_pin_unlock", {pin, setup: status === "setup"});
      if (!result.error && result.data === "ok") { setUnlocked(true); setPin(""); setConfirmPin(""); setStatus("locked"); }
      else toast.error(result.data === "blocked" ? "Limite de tentativas. Aguarde 15 minutos." : "Código inválido ou acesso indisponível.");
    } finally { setBusy(false); }
  }
  if (unlocked) return <FinanceContent />;
  return <main className="min-h-screen bg-background flex items-center justify-center p-5"><Card className="w-full max-w-md"><CardHeader><BrandMark /><CardTitle>Tesouraria restrita</CardTitle></CardHeader><CardContent className="space-y-4">
    {status === "loading" ? <p>Verificando acesso...</p> : status === "setup" || status === "locked" ? <form onSubmit={submit} className="space-y-4">
      <p>{status === "setup" ? "Cadastre o código único de seis dígitos." : "Digite o código de segurança da tesouraria."}</p>
      <Label htmlFor="treasury-pin">Código de segurança</Label><Input id="treasury-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={6} pattern="[0-9]{6}" required value={pin} onChange={e=>setPin(e.target.value.replace(/[^0-9]/g,""))} />
      {status === "setup" && <><Label htmlFor="treasury-confirm">Confirme o código</Label><Input id="treasury-confirm" type="password" inputMode="numeric" maxLength={6} required value={confirmPin} onChange={e=>setConfirmPin(e.target.value.replace(/[^0-9]/g,""))} /></>}
      <Button className="w-full" disabled={busy || pin.length !== 6} type="submit">{busy ? "Validando..." : status === "setup" ? "Cadastrar e desbloquear" : "Desbloquear tesouraria"}</Button>
    </form> : <p>{status === "waiting" ? "Aguarde o administrador cadastrar o código." : "Acesso indisponível. Contate o administrador."}</p>}
    <Button variant="outline" className="w-full" onClick={()=>void navigate({to:"/painel"})}>Voltar ao painel</Button>
  </CardContent></Card></main>;
}

function FinanceContent() {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cash, setCash] = useState<CashSummary | null>(null);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, "0"));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [typeFilter, setTypeFilter] = useState("todos");
  const [dueOrder, setDueOrder] = useState<DueOrder>("asc");
  const [reportPeriod, setReportPeriod] = useState<"mes" | "trimestre" | "semestre">("mes");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<EntryForm>(blank);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data: session } = await supabase.auth.getSession();
    if (!session.session) {
      await navigate({ to: "/auth", replace: true });
      return;
    }
    const currentUserId = session.session.user.id;
    setUserId(currentUserId);
    const { data: roles, error: roleError } = await supabase.from("user_roles").select("role").eq("user_id", currentUserId);
    if (roleError || !roles?.some((role) => role.role === "admin" || role.role === "tesoureiro")) {
      toast.error("Acesso restrito à tesouraria.");
      await navigate({ to: "/painel", replace: true });
      return;
    }

    const firstDay = `${year}-${month}-01`;
    const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).toISOString().slice(0, 10);
    const [entryResult, memberResult, cashResult] = await Promise.all([
      supabase.from("financial_entries").select("id, entry_type, amount_cents, entry_date, payment_method, member_id, notes, category, is_cancelled, cancelled_at, receipt_path, is_paid, due_date, paid_at").gte("entry_date", firstDay).lte("entry_date", lastDay).order("entry_date", { ascending: false }),
      supabase.from("treasury_member_options").select("id, full_name").order("full_name"),
      fetchCashSummary().catch(() => null),
    ]);
    setCash(cashResult);
    if (entryResult.error || memberResult.error) {
      setError("Não foi possível carregar o financeiro. Verifique as políticas RLS e a conexão do Supabase.");
    } else {
      setEntries(entryResult.data ?? []);
      setMembers(memberResult.data ?? []);
    }
    setLoading(false);
  }, [navigate, month, year]);

  useEffect(() => { void load(); }, [load]);

  const memberNames = useMemo(() => new Map(members.map((member) => [member.id, member.full_name])), [members]);
  const filtered = useMemo(() => entries.filter((entry) => {
    // Despesas canceladas permanecem no histórico do banco, mas não aparecem no painel da tesouraria.
    if (entry.entry_type === "despesa" && entry.is_cancelled) return false;
    const typeOk = typeFilter === "todos" || entry.entry_type === typeFilter;
    const name = entry.member_id ? memberNames.get(entry.member_id) ?? "" : "anonimo";
    const searchOk = !search.trim() || name.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")) || entry.notes?.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR"));
    return typeOk && searchOk;
  }), [entries, typeFilter, search, memberNames]);
  const displayEntries = useMemo(() => sortExpensesByDueDate(filtered, dueOrder), [filtered, dueOrder]);

  const totals = useMemo(() => filtered.reduce((result, entry) => {
    if (entry.is_cancelled) return result;
    if (entry.entry_type === "dizimo") result.tithe += entry.amount_cents;
    else if (entry.entry_type === "oferta") result.offering += entry.amount_cents;
    else if (entry.is_paid) result.expenses += entry.amount_cents;
    else result.pending += entry.amount_cents;
    return result;
  }, { tithe: 0, offering: 0, expenses: 0, pending: 0 }), [filtered]);

  function openNew(entryType: EntryForm["entry_type"]) {
    setEditingId(null);
    setForm({ ...blank, entry_type: entryType, entry_date: new Date().toLocaleDateString("en-CA") });
    setReceiptFile(null);
    setFormOpen(true);
  }
  function openEdit(entry: Entry) {
    if (entry.is_cancelled) return;
    setEditingId(entry.id);
    setReceiptFile(null);
    setForm({
      entry_type: entry.entry_type,
      amount: (entry.amount_cents / 100).toFixed(2).replace(".", ","),
      entry_date: entry.entry_date,
      payment_method: entry.payment_method,
      member_id: entry.member_id ?? "",
      notes: entry.notes ?? "",
      category: entry.category ?? "",
      is_paid: entry.is_paid,
      due_date: entry.due_date ?? "",
      paid_at: entry.paid_at ?? "",
    });
    setFormOpen(true);
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cents = toCents(form.amount);
    if (cents <= 0) {
      toast.error("Informe um valor maior que zero.");
      return;
    }
    if (form.entry_type === "despesa" && receiptFile && receiptFile.size > 10 * 1024 * 1024) {
      toast.error("A nota deve ter no máximo 10 MB.");
      return;
    }
    setSaving(true);
    const payload = {
      entry_type: form.entry_type,
      amount_cents: cents,
      entry_date: form.entry_date,
      payment_method: form.payment_method,
      member_id: form.entry_type === "dizimo" ? form.member_id || null : null,
      notes: form.notes.trim() || null,
      category: form.entry_type === "despesa" ? form.category.trim() || null : null,
      is_paid: form.entry_type !== "despesa" || form.is_paid,
      due_date: form.entry_type === "despesa" ? form.due_date || null : null,
      paid_at: form.entry_type === "despesa" && form.is_paid ? form.paid_at || form.entry_date : null,
    };
    const result = editingId
      ? await supabase.from("financial_entries").update(payload).eq("id", editingId).select("id").single()
      : await supabase.from("financial_entries").insert({ ...payload, created_by: userId }).select("id").single();
    if (result.error || !result.data?.id) {
      toast.error("Não foi possível salvar o lançamento. " + result.error.message);
      setSaving(false);
      return;
    }
    if (form.entry_type === "despesa" && receiptFile) {
      const safeName = receiptFile.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
      const storagePath = result.data.id + "/" + Date.now() + "-" + safeName;
      const upload = await supabase.storage.from("treasury-receipts").upload(storagePath, receiptFile, { contentType: receiptFile.type, upsert: false });
      if (upload.error) {
        toast.error("Despesa salva, mas não foi possível anexar a nota: " + upload.error.message);
      } else {
        const attached = await supabase.from("financial_entries").update({ receipt_path: storagePath }).eq("id", result.data.id);
        if (attached.error) toast.error("Arquivo enviado, mas não foi possível vinculá-lo à despesa.");
      }
    }
    toast.success(editingId ? "Lançamento atualizado." : form.entry_type === "despesa" ? "Despesa registrada." : "Entrada registrada.");
    setFormOpen(false);
    setSaving(false);
    await load();
  }

  async function toggleExpensePaid(entry: Entry) {
    if (entry.entry_type !== "despesa" || entry.is_cancelled) return;
    const nextPaid = !entry.is_paid;
    const { error: updateError } = await supabase.from("financial_entries").update({
      is_paid: nextPaid,
      paid_at: nextPaid ? new Date().toLocaleDateString("en-CA") : null,
    }).eq("id", entry.id);
    if (updateError) {
      toast.error("Não foi possível alterar a situação da despesa: " + updateError.message);
      return;
    }
    toast.success(nextPaid ? "Despesa marcada como paga." : "Despesa marcada como pendente.");
    await load();
  }

  async function openReceipt(path: string) {
    const { data, error: urlError } = await supabase.storage.from("treasury-receipts").createSignedUrl(path, 60);
    if (urlError || !data?.signedUrl) { toast.error("Não foi possível abrir o comprovante."); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function cancelEntry(entry: Entry) {
    if (!window.confirm("Cancelar este lançamento? O registro será preservado, mas deixará de compor os totais.")) return;
    const { error: cancelError } = await supabase.from("financial_entries").update({
      is_cancelled: true,
      cancelled_at: new Date().toISOString(),
      cancelled_by: userId,
    }).eq("id", entry.id);
    if (cancelError) {
      toast.error("Não foi possível cancelar o lançamento.");
      return;
    }
    toast.success("Lançamento cancelado e preservado no histórico.");
    await load();
  }

  function exportPdf() {
    const rows = filtered.map((entry) => `<tr><td>${new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${entry.entry_date}T12:00:00Z`))}</td><td>${entry.entry_type === "dizimo" ? "Dízimo" : entry.entry_type === "oferta" ? "Oferta" : "Despesa"}</td><td>${entry.category ?? "—"}</td><td>${paymentLabels[entry.payment_method]}</td><td>${brl(entry.amount_cents)}</td><td>${entry.is_cancelled ? "Cancelado" : entry.entry_type === "despesa" ? (entry.is_paid ? "Paga" : "Pendente") : "Ativo"}</td></tr>`).join("");
    const monthLabel = monthNames[Number(month) - 1] ?? month;
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório Financeiro - MARC</title><style>
      *{box-sizing:border-box}body{font:13px Arial,sans-serif;padding:28px;color:#222}.cabecalho{display:flex;align-items:center;gap:20px;border-bottom:2px solid #b89a58;padding-bottom:18px}.logo{width:118px;height:82px;object-fit:contain}.identidade h2{font-size:17px;margin:0 0 5px}.identidade p{margin:0;color:#555}.titulo{margin:22px 0 5px;font-size:21px}.periodo{color:#555;margin:0}.totais{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 24px;margin-top:22px;padding:14px;background:#f5f5f5;line-height:1.7}.saldo{font-weight:bold;border-top:1px solid #ccc;padding-top:5px}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#eee}.assinaturas{display:grid;grid-template-columns:1fr 1fr;gap:60px;margin:76px 24px 0;text-align:center;break-inside:avoid}.assinatura{border-top:1px solid #333;padding-top:8px}.assinatura strong{display:block;font-size:12px}.assinatura span{font-size:11px;color:#555}@media print{body{padding:0}.assinaturas{margin-top:76px}}
      </style></head><body><header class="cabecalho"><img class="logo" src="/imagens/logo-marc.jpeg" alt="Logomarca MARC"><div class="identidade"><h2>Ministério Aliança Renascendo em Cristo</h2><p>Relatório oficial da tesouraria</p></div></header><h1 class="titulo">Relatório Financeiro</h1><p class="periodo">Período: ${monthLabel}/${year} · Emitido em ${new Date().toLocaleDateString("pt-BR")}</p><section class="totais"><div><b>Dízimos:</b> ${brl(totals.tithe)}</div><div><b>Ofertas:</b> ${brl(totals.offering)}</div><div><b>Despesas pagas:</b> ${brl(totals.expenses)}</div><div><b>Despesas pendentes:</b> ${brl(totals.pending)}</div><div class="saldo"><b>Saldo final:</b> ${brl(totals.tithe + totals.offering - totals.expenses)}</div></section><table><thead><tr><th>Data</th><th>Tipo</th><th>Categoria</th><th>Pagamento</th><th>Valor</th><th>Situação</th></tr></thead><tbody>${rows}</tbody></table><section class="assinaturas"><div class="assinatura"><strong>Tesoureiro(a)</strong><span>Ministério Aliança Renascendo em Cristo</span></div><div class="assinatura"><strong>Pastor Presidente</strong><span>Ministério Aliança Renascendo em Cristo</span></div></section></body></html>`;
    const w = window.open("", "_blank");
    if (!w) { toast.error("Permita pop-ups para gerar o PDF."); return; }
    w.onload = () => w.print();
    w.document.write(html);
    w.document.close();
  }


  async function exportAccountability() {
    const selectedMonth = Number(month);
    const selectedYear = Number(year);
    let startMonth = selectedMonth;
    let endMonth = selectedMonth;
    if (reportPeriod === "trimestre") {
      startMonth = Math.floor((selectedMonth - 1) / 3) * 3 + 1;
      endMonth = startMonth + 2;
    } else if (reportPeriod === "semestre") {
      startMonth = selectedMonth <= 6 ? 1 : 7;
      endMonth = startMonth + 5;
    }
    const startDate = `${selectedYear}-${String(startMonth).padStart(2, "0")}-01`;
    const endDate = new Date(Date.UTC(selectedYear, endMonth, 0)).toISOString().slice(0, 10);
    const { data, error: reportError } = await supabase.from("financial_entries")
      .select("entry_type, amount_cents, entry_date, category, is_cancelled, is_paid")
      .lte("entry_date", endDate)
      .order("entry_date", { ascending: true });
    if (reportError || !data) {
      toast.error("Não foi possível montar a prestação de contas.");
      return;
    }
    const active = data.filter((entry) => !entry.is_cancelled);
    const before = active.filter((entry) => entry.entry_date < startDate);
    const periodEntries = active.filter((entry) => entry.entry_date >= startDate && entry.entry_date <= endDate);
    const balanceOf = (items: typeof active) => items.reduce((sum, entry) => sum + (entry.entry_type === "despesa" ? (entry.is_paid ? -entry.amount_cents : 0) : entry.amount_cents), 0);
    const opening = balanceOf(before);
    const incomeTithe = periodEntries.filter((entry) => entry.entry_type === "dizimo").reduce((sum, entry) => sum + entry.amount_cents, 0);
    const incomeOffering = periodEntries.filter((entry) => entry.entry_type === "oferta").reduce((sum, entry) => sum + entry.amount_cents, 0);
    const expenses = periodEntries.filter((entry) => entry.entry_type === "despesa" && entry.is_paid);
    const pendingExpenses = periodEntries.filter((entry) => entry.entry_type === "despesa" && !entry.is_paid).reduce((sum, entry) => sum + entry.amount_cents, 0);
    const expenseTotal = expenses.reduce((sum, entry) => sum + entry.amount_cents, 0);
    const closing = opening + incomeTithe + incomeOffering - expenseTotal;
    const byCategory = new Map<string, number>();
    expenses.forEach((entry) => {
      const key = entry.category || "Outros";
      byCategory.set(key, (byCategory.get(key) || 0) + entry.amount_cents);
    });
    const categoryRows = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([category, amount]) => `<tr><td>${category}</td><td>${brl(amount)}</td></tr>`).join("");
    const periodLabel = reportPeriod === "mes" ? monthNames[startMonth - 1] : reportPeriod === "trimestre" ? `${Math.ceil(startMonth / 3)}º Trimestre` : `${startMonth === 1 ? "1º" : "2º"} Semestre`;
    const dateLabel = `${String(startMonth).padStart(2, "0")}/${selectedYear} a ${String(endMonth).padStart(2, "0")}/${selectedYear}`;
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prestação de Contas - MARC</title><style>
      *{box-sizing:border-box}body{font:13px Arial,sans-serif;padding:30px;color:#222;max-width:900px;margin:auto}.head{display:flex;align-items:center;gap:18px;border-bottom:2px solid #b89a58;padding-bottom:16px}.logo{width:105px;height:78px;object-fit:contain}.head h2{font-size:17px;margin:0 0 6px}.head p{margin:0;color:#555}.title{text-align:center;margin:26px 0 5px;font-size:22px;text-transform:uppercase}.period{text-align:center;color:#555;margin:0 0 24px}.intro{line-height:1.6;margin:18px 0}.summary{width:100%;border-collapse:collapse;margin:18px 0}.summary td{padding:11px;border-bottom:1px solid #ddd}.summary td:last-child{text-align:right;font-weight:bold}.summary .final{font-size:15px;background:#f4f1e9;border-top:2px solid #b89a58}.section{font-size:15px;margin:26px 0 8px}table.detail{width:100%;border-collapse:collapse}table.detail th,table.detail td{border:1px solid #ddd;padding:9px;text-align:left}table.detail th{background:#f1f1f1}table.detail td:last-child{text-align:right}.note{margin-top:24px;line-height:1.6}.sign{display:grid;grid-template-columns:1fr 1fr;gap:55px;margin:78px 18px 0;text-align:center;break-inside:avoid}.line{border-top:1px solid #333;padding-top:9px}.line b{display:block}.line small{color:#555}@media print{body{padding:0}}</style></head><body>
      <header class="head"><img class="logo" src="/imagens/logo-marc.jpeg" alt="Logomarca"><div><h2>Ministério Aliança Renascendo em Cristo</h2><p>Prestação de contas à igreja</p></div></header>
      <h1 class="title">Prestação de Contas</h1><p class="period">${periodLabel} · ${dateLabel}</p>
      <p class="intro">Apresentamos à igreja o demonstrativo financeiro referente ao período acima, com os valores registrados de entradas e despesas, para fins de transparência e acompanhamento da administração dos recursos.</p>
      <h2 class="section">Resumo financeiro</h2><table class="summary"><tbody>
      <tr><td>Saldo inicial do período</td><td>${brl(opening)}</td></tr><tr><td>Dízimos recebidos</td><td>${brl(incomeTithe)}</td></tr><tr><td>Ofertas recebidas</td><td>${brl(incomeOffering)}</td></tr><tr><td>Despesas pagas</td><td>− ${brl(expenseTotal)}</td></tr><tr><td>Despesas pendentes (não abatidas)</td><td>${brl(pendingExpenses)}</td></tr><tr class="final"><td><b>Saldo final</b></td><td>${brl(closing)}</td></tr>
      </tbody></table>
      <h2 class="section">Despesas por categoria</h2><table class="detail"><thead><tr><th>Categoria</th><th>Valor</th></tr></thead><tbody>${categoryRows || '<tr><td colspan="2">Nenhuma despesa registrada no período.</td></tr>'}</tbody></table>
      <p class="note">Declaramos que os valores apresentados correspondem aos lançamentos registrados na tesouraria até a data de emissão deste documento. Emitido em ${new Date().toLocaleDateString("pt-BR")}.</p>
      <section class="sign"><div class="line"><b>Tesoureiro(a)</b><small>Ministério Aliança Renascendo em Cristo</small></div><div class="line"><b>Pastor Presidente</b><small>Ministério Aliança Renascendo em Cristo</small></div></section>
      </body></html>`;
    const w = window.open("", "_blank");
    if (!w) { toast.error("Permita pop-ups para gerar o PDF."); return; }
    w.onload = () => w.print();
    w.document.write(html);
    w.document.close();
  }

  function exportCsv() {
    const rows = [
      ["Data", "Tipo", "Categoria", "Valor (R$)", "Forma de pagamento", "Membro", "Observação", "Situação", "Vencimento", "Data de pagamento"],
      ...filtered.map((entry) => [
        new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${entry.entry_date}T12:00:00Z`)),
        entry.entry_type === "dizimo" ? "Dízimo" : entry.entry_type === "oferta" ? "Oferta" : "Despesa",
        entry.category ?? "",
        (entry.amount_cents / 100).toFixed(2).replace(".", ","),
        paymentLabels[entry.payment_method],
        entry.member_id ? memberNames.get(entry.member_id) ?? "Membro inativo" : "Anônimo",
        entry.notes ?? "",
        entry.is_cancelled ? "Cancelado" : entry.entry_type === "despesa" ? (entry.is_paid ? "Paga" : "Pendente") : "Ativo",
        entry.due_date ?? "",
        entry.paid_at ?? "",
      ]),
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `marc-financeiro-${year}-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/95 px-4 py-4 backdrop-blur md:px-8"><div className="flex items-center gap-3"><BrandMark /><BrandName /></div><Button variant="outline" size="sm" onClick={() => navigate({ to: "/painel" })}><ArrowLeft /> Painel</Button></header>
      <main className="mx-auto max-w-6xl px-4 py-8 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-sm font-medium text-primary">Área exclusiva da tesouraria</p><h1 className="mt-1 font-display text-3xl font-semibold">Tesouraria</h1><p className="mt-2 text-sm text-muted-foreground">Controle de entradas, despesas e saldo da igreja.</p></div><div className="flex gap-2"><Button variant="outline" onClick={exportCsv} disabled={!filtered.length}><Download /> Exportar CSV</Button><Button variant="outline" onClick={exportPdf} disabled={!filtered.length}><Download /> Relatório PDF</Button><select aria-label="Período da prestação de contas" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={reportPeriod} onChange={(event) => setReportPeriod(event.target.value as "mes" | "trimestre" | "semestre")}><option value="mes">Mês</option><option value="trimestre">Trimestre</option><option value="semestre">Semestre</option></select><Button variant="outline" onClick={() => void exportAccountability()}><Download /> Prestação de contas</Button><Button onClick={() => openNew("dizimo")}><Plus /> Adicionar entrada</Button><Button variant="outline" onClick={() => openNew("despesa")}><Plus /> Adicionar saída</Button></div></div>
        <Card className="mt-7 border-primary/20 bg-primary/5 shadow-card">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="font-display text-xl">Caixa disponível</CardTitle>
              <Wallet className="text-primary" size={24} />
            </div>
          </CardHeader>
          <CardContent aria-live="polite" className="space-y-3">
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Calculando saldo...</p>
            ) : cash ? (
              <>
                <p className={`tabular text-3xl font-semibold sm:text-4xl ${cash.received - cash.paid < 0 ? "text-destructive" : "text-success"}`}>{brl(cash.received - cash.paid)}</p>
                <div className="grid gap-2 text-sm sm:grid-cols-2">
                  <div><span className="text-muted-foreground">Total recebido:</span> <strong>{brl(cash.received)}</strong></div>
                  <div><span className="text-muted-foreground">Total pago:</span> <strong>{brl(cash.paid)}</strong></div>
                </div>
                <p className="text-xs text-muted-foreground">Saldo acumulado dos lançamentos até hoje, incluindo todos os meses e formas de pagamento. Despesas pendentes não são descontadas.</p>
              </>
            ) : (
              <p role="alert" className="text-sm text-destructive">Não foi possível calcular o caixa. <button type="button" className="font-medium underline" onClick={() => void load()}>Tentar novamente</button></p>
            )}
          </CardContent>
        </Card>
        <div className="mt-4 grid gap-4 sm:grid-cols-3"><Card className="border-0 shadow-card"><CardContent className="p-5"><p className="text-sm text-muted-foreground">Total de dízimos</p><p className="mt-2 tabular text-2xl font-semibold">{brl(totals.tithe)}</p></CardContent></Card><Card className="border-0 shadow-card"><CardContent className="p-5"><p className="text-sm text-muted-foreground">Total de ofertas</p><p className="mt-2 tabular text-2xl font-semibold">{brl(totals.offering)}</p></CardContent></Card><Card className="border-0 shadow-card"><CardContent className="p-5"><p className="text-sm text-muted-foreground">Despesas pagas</p><p className="mt-2 tabular text-2xl font-semibold">{brl(totals.expenses)}</p></CardContent></Card></div>
        <Card className="mt-4 border-0 shadow-card"><CardContent className="flex flex-wrap items-center justify-between gap-2 p-5"><span className="text-sm font-medium">Despesas pendentes no período</span><span className="text-xl font-semibold text-amber-600">{brl(totals.pending)}</span></CardContent></Card>
        <Card className="mt-6 border-0 shadow-card"><CardHeader><div className="flex items-center justify-between"><CardTitle className="font-display text-xl">Lançamentos</CardTitle><Wallet className="text-gold" /></div></CardHeader><CardContent>
          <div className="mb-5 grid gap-3 sm:grid-cols-4"><div className="relative sm:col-span-2"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" size={17} /><Input className="pl-9" placeholder="Buscar membro ou observação" value={search} onChange={(event) => setSearch(event.target.value)} /></div><select aria-label="Mês" className="h-10 rounded-md border border-input bg-background px-3 text-sm" value={month} onChange={(event) => setMonth(event.target.value)}>{monthNames.map((name, index) => <option key={name} value={String(index + 1).padStart(2, "0")}>{name}</option>)}</select><Input aria-label="Ano" type="number" min="2020" max="2100" value={year} onChange={(event) => setYear(event.target.value)} /></div>
          <div className="mb-4 flex flex-wrap gap-2"><Button size="sm" variant={typeFilter === "todos" ? "soft" : "outline"} onClick={() => setTypeFilter("todos")}>Todos</Button><Button size="sm" variant={typeFilter === "dizimo" ? "soft" : "outline"} onClick={() => setTypeFilter("dizimo")}>Dízimos</Button><Button size="sm" variant={typeFilter === "oferta" ? "soft" : "outline"} onClick={() => setTypeFilter("oferta")}>Ofertas</Button><Button size="sm" variant={typeFilter === "despesa" ? "soft" : "outline"} onClick={() => setTypeFilter("despesa")}>Despesas</Button></div>
          {(typeFilter === "todos" || typeFilter === "despesa") ? (
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
              <Label htmlFor="expense-due-order">Ordenar despesas por vencimento</Label>
              <select id="expense-due-order" className="h-9 rounded-md border bg-background px-3 text-sm text-foreground" value={dueOrder} onChange={(event) => setDueOrder(event.target.value === "desc" ? "desc" : "asc")}>
                <option value="asc">Mais próximo primeiro</option>
                <option value="desc">Mais distante primeiro</option>
              </select>
              <span className="text-xs text-muted-foreground">Clique no vencimento para editar.</span>
            </div>
          ) : null}
          {error ? <div role="alert" className="mb-4 flex gap-2 rounded-lg bg-destructive-soft p-3 text-sm text-destructive"><ShieldAlert size={18} />{error}</div> : null}
          {loading ? <div className="flex justify-center py-12 text-sm text-muted-foreground"><Loader2 className="mr-2 animate-spin" /> Carregando lançamentos...</div> : filtered.length ? <div className="overflow-x-auto"><table className="w-full min-w-[880px] text-left text-sm"><thead><tr className="border-b text-xs uppercase tracking-wide text-muted-foreground"><th className="pb-3 font-medium">Data</th><th className="pb-3 font-medium">Vencimento</th><th className="pb-3 font-medium">Tipo</th><th className="pb-3 font-medium">Pessoa</th><th className="pb-3 font-medium">Pagamento</th><th className="pb-3 font-medium">Valor</th><th className="pb-3 font-medium">Comprovante</th><th className="pb-3 font-medium">Situação</th><th className="pb-3 text-right font-medium">Ações</th></tr></thead><tbody className="divide-y">{displayEntries.map((entry) => <tr key={entry.id} className={entry.is_cancelled ? "opacity-55" : ""}><td className="py-3 pr-3">{new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${entry.entry_date}T12:00:00Z`))}</td><td className="py-3 pr-3">{entry.entry_type === "despesa" && !entry.is_cancelled ? <Button variant="ghost" size="sm" className="whitespace-nowrap px-1" aria-label="Editar vencimento da despesa" onClick={() => openEdit(entry)}>{entry.due_date ? new Date(`${entry.due_date}T12:00:00Z`).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "Definir data"}<Pencil size={14} /></Button> : "—"}</td><td className="py-3 pr-3">{entry.entry_type === "dizimo" ? "Dízimo" : entry.entry_type === "oferta" ? "Oferta" : "Despesa"}</td><td className="py-3 pr-3">{entry.entry_type === "despesa" ? entry.category ?? "—" : entry.entry_type === "oferta" || !entry.member_id ? "Anônimo" : memberNames.get(entry.member_id) ?? "Membro inativo"}</td><td className="py-3 pr-3">{paymentLabels[entry.payment_method]}</td><td className="py-3 pr-3 tabular font-semibold">{brl(entry.amount_cents)}</td><td className="py-3 pr-3">{entry.receipt_path ? <Button variant="ghost" size="sm" onClick={() => void openReceipt(entry.receipt_path!)}><Paperclip size={15} /> Ver nota</Button> : "—"}</td><td className="py-3 pr-3">{entry.is_cancelled ? <span className="text-xs text-destructive">Cancelado</span> : entry.entry_type === "despesa" ? <span className={entry.is_paid ? "text-xs font-medium text-success" : "text-xs font-medium text-amber-600"}>{entry.is_paid ? "Paga" : "Pendente"}</span> : <span className="text-xs text-success">Ativo</span>}</td><td className="py-3 text-right"><div className="inline-flex gap-1">{!entry.is_cancelled ? <>{entry.entry_type === "despesa" ? <Button variant="outline" size="sm" onClick={() => void toggleExpensePaid(entry)}>{entry.is_paid ? "Marcar pendente" : "Marcar paga"}</Button> : null}<Button variant="ghost" size="icon" aria-label="Editar lançamento" onClick={() => openEdit(entry)}><Pencil size={16} /></Button><Button variant="ghost" size="icon" aria-label="Cancelar lançamento" onClick={() => void cancelEntry(entry)}><Ban size={16} /></Button></> : null}</div></td></tr>)}</tbody></table></div> : <div className="py-12 text-center"><Wallet className="mx-auto text-muted-foreground" size={28} /><p className="mt-3 text-sm font-medium">Nenhum lançamento neste período</p><p className="mt-1 text-xs text-muted-foreground">Altere os filtros ou registre uma nova entrada.</p></div>}
          <p className="mt-4 border-t pt-4 text-right text-sm font-semibold">Entradas: {brl(totals.tithe + totals.offering)} · Despesas pagas: {brl(totals.expenses)} · A pagar: {brl(totals.pending)} · Saldo: {brl(totals.tithe + totals.offering - totals.expenses)}</p>
        </CardContent></Card>
        {formOpen ? <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setFormOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="entry-form-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl bg-card p-5 shadow-raised sm:rounded-2xl sm:p-7"><div className="mb-5 flex items-center justify-between"><div><h2 id="entry-form-title" className="font-display text-2xl font-semibold">{editingId ? "Editar lançamento" : "Novo lançamento"}</h2><p className="mt-1 text-sm text-muted-foreground">Registre uma entrada ou despesa da igreja.</p></div><Button variant="ghost" size="icon" aria-label="Fechar" onClick={() => setFormOpen(false)}><X /></Button></div>
          <form onSubmit={saveEntry} className="space-y-4"><div className="grid gap-4 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="entry-type">Tipo</Label><select id="entry-type" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.entry_type} onChange={(event) => setForm({ ...form, entry_type: event.target.value as EntryForm["entry_type"], member_id: "" })}><option value="dizimo">Dízimo</option><option value="oferta">Oferta</option><option value="despesa">Despesa</option></select></div><div className="space-y-1.5"><Label htmlFor="entry-amount">Valor (R$)</Label><Input id="entry-amount" required inputMode="decimal" placeholder="0,00" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></div></div>
            <div className="grid gap-4 sm:grid-cols-2"><div className="space-y-1.5"><Label htmlFor="entry-date">Data</Label><Input id="entry-date" required type="date" value={form.entry_date} onChange={(event) => setForm({ ...form, entry_date: event.target.value })} /></div><div className="space-y-1.5"><Label htmlFor="entry-payment">Forma de pagamento</Label><select id="entry-payment" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.payment_method} onChange={(event) => setForm({ ...form, payment_method: event.target.value as EntryForm["payment_method"] })}><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="transferencia">Transferência</option><option value="outro">Outro</option></select></div></div>
            {form.entry_type === "despesa" ? <div className="space-y-1.5"><Label htmlFor="entry-category">Categoria da despesa</Label><select id="entry-category" required className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}><option value="">Selecione</option>{expenseCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></div> : form.entry_type === "dizimo" ? <div className="space-y-1.5"><Label htmlFor="entry-member">Membro (opcional)</Label><select id="entry-member" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.member_id} onChange={(event) => setForm({ ...form, member_id: event.target.value })}><option value="">Dízimo anônimo</option>{members.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}</select></div> : <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">As ofertas são registradas sem identificação do doador.</p>}
            {form.entry_type === "despesa" ? <div className="space-y-2 rounded-lg border border-dashed p-3"><Label htmlFor="entry-receipt">Nota fiscal ou comprovante</Label><Input id="entry-receipt" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => setReceiptFile(event.target.files?.[0] ?? null)} /><p className="text-xs text-muted-foreground">Anexe foto ou PDF da nota (máximo 10 MB). O arquivo ficará vinculado a esta despesa.</p>{receiptFile ? <p className="flex items-center gap-2 text-sm"><FileUp size={16} />{receiptFile.name}</p> : null}</div> : null}
            {form.entry_type === "despesa" ? <div className="rounded-lg border p-3 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5"><Label htmlFor="expense-due">Data de vencimento (opcional)</Label><Input id="expense-due" type="date" value={form.due_date} onChange={(event) => setForm({ ...form, due_date: event.target.value })} /></div>
                <div className="space-y-1.5"><Label htmlFor="expense-status">Situação da despesa</Label><select id="expense-status" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.is_paid ? "paga" : "pendente"} onChange={(event) => setForm({ ...form, is_paid: event.target.value === "paga", paid_at: event.target.value === "paga" ? (form.paid_at || new Date().toLocaleDateString("en-CA")) : "" })}><option value="pendente">Pendente (não paga)</option><option value="paga">Paga</option></select></div>
              </div>
              {form.is_paid ? <div className="space-y-1.5"><Label htmlFor="expense-paid-at">Data de pagamento</Label><Input id="expense-paid-at" type="date" value={form.paid_at} onChange={(event) => setForm({ ...form, paid_at: event.target.value })} /></div> : null}
              <p className="text-xs text-muted-foreground">Despesas pendentes aparecem no controle a pagar e não são descontadas do saldo até serem marcadas como pagas.</p>
            </div> : null}
            <div className="space-y-1.5"><Label htmlFor="entry-notes">Observação</Label><textarea id="entry-notes" rows={3} maxLength={1000} className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} /></div>
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end"><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancelar</Button><Button type="submit" disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : null} Salvar lançamento</Button></div>
          </form></section></div> : null}
      </main>
    </div>
  );
}
