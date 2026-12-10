-- Perfil exclusivo da tesouraria e permissões do módulo financeiro.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'tesoureiro';

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('admin', 'secretaria', 'tesoureiro')
  )
$$;

DROP POLICY IF EXISTS "Admin vê lançamentos" ON public.financial_entries;
DROP POLICY IF EXISTS "Admin registra lançamentos" ON public.financial_entries;
DROP POLICY IF EXISTS "Admin corrige lançamentos" ON public.financial_entries;

CREATE POLICY "Tesouraria e admin veem lançamentos" ON public.financial_entries
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro'));
CREATE POLICY "Tesouraria e admin registram lançamentos" ON public.financial_entries
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro'));
CREATE POLICY "Tesouraria e admin corrigem lançamentos" ON public.financial_entries
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro'));

ALTER TABLE public.financial_entries
  ADD COLUMN IF NOT EXISTS category text
  CHECK (category IS NULL OR char_length(category) <= 80);
