CREATE UNIQUE INDEX IF NOT EXISTS "question_attempts_session_question" ON "app"."question_attempts" USING btree ("session_id","question_id") WHERE "app"."question_attempts"."session_id" is not null;
