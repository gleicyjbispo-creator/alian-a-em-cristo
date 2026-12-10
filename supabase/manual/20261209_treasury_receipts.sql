-- Anexos privados de notas fiscais e comprovantes das despesas da tesouraria.
-- Execute este script no SQL Editor do Supabase.

ALTER TABLE public.financial_entries ADD COLUMN IF NOT EXISTS receipt_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('treasury-receipts', 'treasury-receipts', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760, allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Treasury receipts select" ON storage.objects;
CREATE POLICY "Treasury receipts select" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'treasury-receipts' AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro')));

DROP POLICY IF EXISTS "Treasury receipts insert" ON storage.objects;
CREATE POLICY "Treasury receipts insert" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'treasury-receipts' AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro')));

DROP POLICY IF EXISTS "Treasury receipts update" ON storage.objects;
CREATE POLICY "Treasury receipts update" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'treasury-receipts' AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro'))) WITH CHECK (bucket_id = 'treasury-receipts' AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro')));

DROP POLICY IF EXISTS "Treasury receipts delete" ON storage.objects;
CREATE POLICY "Treasury receipts delete" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'treasury-receipts' AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'tesoureiro')));
