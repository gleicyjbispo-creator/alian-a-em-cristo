-- Execute somente depois de 20261209_treasurer_types.sql.
-- O perfil tesoureiro recebe acesso aos lançamentos, mas não às demais áreas administrativas.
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

-- Lista mínima de membros para associar dízimos, sem expor telefone, endereço ou observações.
CREATE OR REPLACE VIEW public.treasury_member_options AS
  SELECT id, full_name FROM public.members WHERE status = 'ativo';
GRANT SELECT ON public.treasury_member_options TO authenticated;
