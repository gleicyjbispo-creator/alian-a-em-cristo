-- Execute somente depois de:
-- 1) 20261209_treasurer_types.sql
-- 2) 20261209_treasurer_role_and_permissions.sql
--
-- A conta ministeriomarcps@gmail.com precisa existir em Supabase > Authentication > Users.
-- Este script NÃO cria usuário nem define senha; apenas concede o perfil tesoureiro.
DO $$
DECLARE
  target_user_id uuid;
BEGIN
  SELECT id
    INTO target_user_id
    FROM auth.users
   WHERE lower(email) = lower('ministeriomarcps@gmail.com')
   ORDER BY created_at
   LIMIT 1;

  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'Conta ministeriomarcps@gmail.com não encontrada em Authentication > Users. Crie a conta primeiro e execute novamente.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.user_roles
     WHERE user_id = target_user_id
       AND role = 'tesoureiro'
  ) THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (target_user_id, 'tesoureiro');
  END IF;
END
$$;
