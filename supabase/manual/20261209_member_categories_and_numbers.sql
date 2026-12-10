-- MARC: cadastro separado de adultos e crianças + numeração permanente de membros.
-- Execute uma única vez no Supabase: SQL Editor > New query > Run.
-- Não apaga nem recria membros e preserva os vínculos financeiros existentes.

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS member_number bigint GENERATED ALWAYS AS IDENTITY,
  ADD COLUMN IF NOT EXISTS member_type text NOT NULL DEFAULT 'adulto',
  ADD COLUMN IF NOT EXISTS guardian_name text,
  ADD COLUMN IF NOT EXISTS guardian_phone text,
  ADD COLUMN IF NOT EXISTS cargo text;

CREATE UNIQUE INDEX IF NOT EXISTS members_member_number_uidx
  ON public.members (member_number);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'members_member_type_check'
      AND conrelid = 'public.members'::regclass
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_member_type_check
      CHECK (member_type IN ('adulto', 'crianca'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'members_child_guardian_check'
      AND conrelid = 'public.members'::regclass
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_child_guardian_check
      CHECK (member_type <> 'crianca' OR (guardian_name IS NOT NULL AND birth_date IS NOT NULL));
  END IF;
END $$;

COMMENT ON COLUMN public.members.member_number IS
  'Número sequencial permanente do membro; não deve ser editado nem reutilizado.';
COMMENT ON COLUMN public.members.member_type IS
  'Categoria do cadastro: adulto ou criança.';
COMMENT ON COLUMN public.members.guardian_name IS
  'Nome do responsável legal quando o cadastro for de criança.';
COMMENT ON COLUMN public.members.guardian_phone IS
  'Telefone/WhatsApp do responsável legal quando o cadastro for de criança.';
COMMENT ON COLUMN public.members.cargo IS
  'Cargo ou função do membro na igreja, quando aplicável.';
