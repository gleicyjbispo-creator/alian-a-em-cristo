-- Execute este arquivo primeiro. Aguarde a conclusão antes de rodar as permissões.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'tesoureiro';
ALTER TYPE public.entry_type ADD VALUE IF NOT EXISTS 'despesa';
ALTER TABLE public.financial_entries ADD COLUMN IF NOT EXISTS category text
  CHECK (category IS NULL OR char_length(category) <= 80);
