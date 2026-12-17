BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS treasury_private;
REVOKE ALL ON SCHEMA treasury_private FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS treasury_private.config (id boolean PRIMARY KEY DEFAULT true CHECK(id), hash text NOT NULL);
CREATE TABLE IF NOT EXISTS treasury_private.access (uid uuid NOT NULL, sid text NOT NULL, expires timestamptz NOT NULL, PRIMARY KEY(uid,sid));
CREATE TABLE IF NOT EXISTS treasury_private.attempts (uid uuid PRIMARY KEY, n integer NOT NULL, since timestamptz NOT NULL);
CREATE OR REPLACE FUNCTION public.treasury_pin_status() RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role::text IN ('admin','tesoureiro')) THEN RETURN 'denied'; END IF;
 IF NOT EXISTS (SELECT 1 FROM treasury_private.config) THEN
 IF EXISTS (SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role::text='admin') THEN RETURN 'setup'; END IF;
 RETURN 'waiting'; END IF;
 RETURN 'locked';
END $$;
CREATE OR REPLACE FUNCTION public.treasury_pin_unlock(pin text, setup boolean DEFAULT false) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h text; a integer; s text := auth.jwt()->>'session_id';
BEGIN
 IF s IS NULL OR public.treasury_pin_status() NOT IN ('setup','locked') THEN RETURN 'denied'; END IF;
 IF pin IS NULL OR pin !~ '^[0-9]{6}$' THEN RETURN 'invalid'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(813742);
 IF setup AND public.treasury_pin_status()='setup' THEN
 INSERT INTO treasury_private.config(id,hash) VALUES(true,extensions.crypt(pin,extensions.gen_salt('bf',12))) ON CONFLICT DO NOTHING;
 END IF;
 SELECT hash INTO h FROM treasury_private.config;
 IF h IS NULL THEN RETURN 'denied'; END IF;
 INSERT INTO treasury_private.attempts VALUES(auth.uid(),1,now()) ON CONFLICT(uid) DO UPDATE SET n=CASE WHEN treasury_private.attempts.since < now()-interval '15 minutes' THEN 1 ELSE treasury_private.attempts.n+1 END, since=CASE WHEN treasury_private.attempts.since < now()-interval '15 minutes' THEN now() ELSE treasury_private.attempts.since END RETURNING n INTO a;
 IF a>5 THEN RETURN 'blocked'; END IF;
 IF extensions.crypt(pin,h)<>h THEN RETURN 'invalid'; END IF;
 DELETE FROM treasury_private.attempts WHERE uid=auth.uid();
 INSERT INTO treasury_private.access VALUES(auth.uid(),s,now()+interval '30 minutes') ON CONFLICT(uid,sid) DO UPDATE SET expires=excluded.expires;
 RETURN 'ok';
END $$;
CREATE OR REPLACE FUNCTION public.treasury_pin_allowed() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM treasury_private.access WHERE uid=auth.uid() AND sid=auth.jwt()->>'session_id' AND expires>now()) AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role::text IN ('admin','tesoureiro'));
$$;
REVOKE ALL ON FUNCTION public.treasury_pin_status(), public.treasury_pin_unlock(text,boolean), public.treasury_pin_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.treasury_pin_status(), public.treasury_pin_unlock(text,boolean), public.treasury_pin_allowed() TO authenticated;
DROP POLICY IF EXISTS treasury_pin_required ON public.financial_entries;
CREATE POLICY treasury_pin_required ON public.financial_entries AS RESTRICTIVE FOR ALL TO authenticated USING (public.treasury_pin_allowed()) WITH CHECK (public.treasury_pin_allowed());
DROP POLICY IF EXISTS treasury_pin_receipts ON storage.objects;
CREATE POLICY treasury_pin_receipts ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated USING (bucket_id <> 'treasury-receipts' OR public.treasury_pin_allowed()) WITH CHECK (bucket_id <> 'treasury-receipts' OR public.treasury_pin_allowed());
COMMIT;
