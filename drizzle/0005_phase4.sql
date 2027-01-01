ALTER TABLE "app"."profiles" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "app"."sessions" ADD COLUMN "draft" jsonb;--> statement-breakpoint
CREATE INDEX "sessions_user_course_kind_started" ON "app"."sessions" USING btree ("user_id","course_id","kind","started_at" DESC NULLS LAST);