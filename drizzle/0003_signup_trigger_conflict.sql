-- Sign-up must not fail because the entitlement is already there.
-- The trigger runs AFTER INSERT ON auth.users; anything it raises aborts the
-- whole sign-up transaction, so a retried or re-created account used to be
-- refused by the entitlements unique pair added in 0002. Same body as 0001,
-- with the entitlements insert made idempotent.
CREATE OR REPLACE FUNCTION app.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app AS $$
BEGIN
  INSERT INTO app.profiles (user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  INSERT INTO app.entitlements (user_id, course_id, source) VALUES (NEW.id, 'mpre', 'free') ON CONFLICT (user_id, course_id) DO NOTHING;
  RETURN NEW;
END $$;
