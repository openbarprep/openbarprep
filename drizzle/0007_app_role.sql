-- Stage 8 B, E4 (October audit F5-04): the app stops connecting as `postgres`.
--
-- Until now the site reached the database as the master `postgres` user, which
-- skips row-level security and can read Supabase's own `auth` schema (password
-- hashes included). This adds `obr_app`, a login role that can reach the eight
-- `app` tables and `app.corrections` and nothing else, and moves the one thing
-- the app did in `auth` (deleting the reader's own sign-in row) into a locked
-- function that only `obr_app` may call.
--
-- NO PASSWORD IN THIS FILE. The owner sets it afterwards, by hand:
--   ALTER ROLE obr_app WITH PASSWORD '<password>';   (or psql's \password obr_app)
-- Until a password is set, nobody can log in as obr_app.
--
-- Safe to run twice: the role is created only if missing, grants repeat
-- harmlessly, policies are dropped and made again, the function is replaced.
--
-- Migrations themselves keep running as `postgres` (DIRECT_DATABASE_URL).
-- A table added to `app` later gets obr_app's table rights from the default
-- privileges below, but NOT a row-level policy: its migration must add an
-- `obr_app_all` policy like the ones here, or obr_app will see no rows in it.
-- (tests/db/app-role.test.ts fails until it does.)
--
-- A function added to `app` later is open to PUBLIC (so to obr_app, and to
-- anon/authenticated if `app` is ever exposed) unless its own migration
-- revokes that, as section 4 does here. A per-schema
-- `ALTER DEFAULT PRIVILEGES ... IN SCHEMA app REVOKE EXECUTE ON FUNCTIONS
-- FROM PUBLIC` would NOT do it: Postgres's own page says a per-schema revoke
-- cannot remove a privilege granted by default, and has no effect. So the
-- rule is kept by a test instead (tests/db/app-role.test.ts): every callable
-- function created in `app` must be revoked from PUBLIC in its migration.

-- 1. The role. LOGIN, and no special powers.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'obr_app') THEN
    CREATE ROLE obr_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
END $$;
--> statement-breakpoint

-- 2. What it may touch: schema `app` only. Nothing is granted on `auth`,
-- `public`, `storage` or any other schema.
GRANT USAGE ON SCHEMA app TO obr_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON
  app.profiles, app.enrollments, app.read_progress, app.question_attempts,
  app.sessions, app.card_reviews, app.plan_progress, app.entitlements
  TO obr_app;
--> statement-breakpoint
-- Corrections are published by hand; the site only reads them.
GRANT SELECT ON app.corrections TO obr_app;
--> statement-breakpoint
-- No `app` table uses a sequence today (ids are gen_random_uuid()); this covers
-- any that appear, and grants nothing when there are none.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA app TO obr_app;
--> statement-breakpoint
-- Tables and sequences that later migrations create (as `postgres`) in `app`.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA app
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO obr_app;
--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA app
  GRANT USAGE, SELECT ON SEQUENCES TO obr_app;
--> statement-breakpoint

-- 3. Row-level security. Every `app` table has RLS on, with policies only for
-- `anon` and `authenticated` (0001), so a plain new role would see zero rows.
-- obr_app gets one policy per table that lets every row through. That is not
-- a weaker rule than before: `postgres` skipped RLS entirely. The app code
-- still filters every query by the signed-in reader's id (repo-drizzle.ts);
-- these policies do not do that for it. What the role buys is the boundary:
-- no `auth` schema, no other schema, no DDL.
--
-- BYPASSRLS is not used: on Supabase `postgres` may not be able to grant it,
-- and a policy scoped TO obr_app is visible in the schema where an attribute
-- on the role is not.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','enrollments','read_progress','question_attempts','sessions','card_reviews','plan_progress','entitlements'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS obr_app_all ON app.%I', t);
    EXECUTE format('CREATE POLICY obr_app_all ON app.%I FOR ALL TO obr_app USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
--> statement-breakpoint
DROP POLICY IF EXISTS obr_app_read ON app.corrections;
--> statement-breakpoint
CREATE POLICY obr_app_read ON app.corrections FOR SELECT TO obr_app USING (true);
--> statement-breakpoint

-- 4. "Delete my account". The app deleted the auth row itself
-- (`delete from auth.users`), which needs a user that can reach `auth`. Now a
-- function does that one delete with its owner's rights, and only obr_app may
-- call it. The app calls it inside the same transaction that clears the eight
-- tables, so the whole removal is still one success or one failure.
--
-- SECURITY DEFINER with an empty search_path and fully named objects, so a
-- caller cannot slip in a table or function of its own under a familiar name.
--
-- It refuses while the reader's `app.profiles` row still exists. The app
-- deletes that row first, in the same transaction, so a normal delete goes
-- through; a bare one-call `select app.delete_auth_user(<id>)` does not. This
-- does not stop someone holding the obr_app password (they can delete the
-- profile row too); it stops a single stray call from removing an account.
CREATE OR REPLACE FUNCTION app.delete_auth_user(target uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.profiles WHERE user_id = target) THEN
    RAISE EXCEPTION 'app.delete_auth_user: delete the app.profiles row first';
  END IF;
  DELETE FROM auth.users WHERE id = target;
END
$$;
--> statement-breakpoint
ALTER FUNCTION app.delete_auth_user(uuid) OWNER TO postgres;
--> statement-breakpoint
-- Postgres lets everyone (PUBLIC) run a new function by default, and Supabase
-- also grants its API roles. Take all of that away, so Supabase's REST API
-- (anon, authenticated, service_role) cannot call it either.
REVOKE ALL ON FUNCTION app.delete_auth_user(uuid) FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.delete_auth_user(uuid) TO obr_app;
