-- Tesouraria: suporte a despesas e categorias.
-- Acesso continua protegido por Supabase Auth + perfil admin. Nenhuma policy anon é criada.
ALTER TYPE public.entry_type ADD VALUE IF NOT EXISTS 'despesa';
ALTER TABLE public.financial_entries
  ADD COLUMN IF NOT EXISTS category text
  CHECK (category IS NULL OR char_length(category) <= 80);
CREATE INDEX IF NOT EXISTS financial_entries_category_idx
  ON public.financial_entries (category)
  WHERE category IS NOT NULL;
