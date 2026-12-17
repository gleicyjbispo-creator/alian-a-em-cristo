-- MARC: habilita o controle de contas a pagar sem recriar lançamentos.
-- Executar UMA VEZ no Supabase > SQL Editor, antes de publicar a nova interface.
-- Despesas antigas permanecem como pagas para preservar o saldo financeiro anterior.
ALTER TABLE public.financial_entries
  ADD COLUMN IF NOT EXISTS is_paid boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS paid_at date;

-- Migração conservadora: registros antigos eram descontados imediatamente do saldo.
-- Por isso permanecem "pagos", com data histórica de lançamento.
UPDATE public.financial_entries
   SET paid_at = entry_date
 WHERE entry_type = 'despesa'
   AND is_paid = true
   AND paid_at IS NULL
   AND is_cancelled = false;

COMMENT ON COLUMN public.financial_entries.is_paid IS
  'Indica se a despesa foi paga. Lançamentos anteriores à migração são considerados pagos.';
COMMENT ON COLUMN public.financial_entries.due_date IS
  'Vencimento da despesa; opcional.';
COMMENT ON COLUMN public.financial_entries.paid_at IS
  'Data em que a despesa foi paga; NULL enquanto pendente.';
