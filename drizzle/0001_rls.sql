-- Row level security: every user table private to its owner, corrections public.
--
-- Note 1: the app's server code talks to Postgres through Drizzle with the pooler
-- role (`postgres`), which BYPASSES RLS. Server code must therefore still filter by
-- the signed-in user id on every query; these policies are not a substitute for that.
-- Note 2: RLS is the safety net for the Supabase REST/JS clients and for any future
-- direct client access. Both hold at the same time.
-- Policies use (select auth.uid()) so Postgres evaluates it once per statement.

-- app schema is reachable by the API roles
GRANT USAGE ON SCHEMA app TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app TO authenticated;
GRANT SELECT ON app.corrections TO anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','enrollments','read_progress','question_attempts','sessions','card_reviews','plan_progress','entitlements'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I_select ON app.%I FOR SELECT TO authenticated USING (user_id = (select auth.uid()))', t, t);
    EXECUTE format('CREATE POLICY %I_insert ON app.%I FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()))', t, t);
    EXECUTE format('CREATE POLICY %I_update ON app.%I FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()))', t, t);
    EXECUTE format('CREATE POLICY %I_delete ON app.%I FOR DELETE TO authenticated USING (user_id = (select auth.uid()))', t, t);
  END LOOP; END $$;
ALTER TABLE app.corrections ENABLE ROW LEVEL SECURITY;
CREATE POLICY corrections_read ON app.corrections FOR SELECT TO anon, authenticated USING (true);

-- profile row on sign-up, and the free MPRE entitlement
CREATE OR REPLACE FUNCTION app.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app AS $$
BEGIN
  INSERT INTO app.profiles (user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  INSERT INTO app.entitlements (user_id, course_id, source) VALUES (NEW.id, 'mpre', 'free');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION app.handle_new_user();
