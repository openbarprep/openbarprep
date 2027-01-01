CREATE SCHEMA "app";
--> statement-breakpoint
CREATE TYPE "app"."attempt_mode" AS ENUM('inline', 'round', 'mixed', 'exam');--> statement-breakpoint
CREATE TYPE "app"."entitlement_source" AS ENUM('free', 'purchase', 'code');--> statement-breakpoint
CREATE TYPE "app"."session_kind" AS ENUM('round', 'mixed', 'exam');--> statement-breakpoint
CREATE TABLE "app"."card_reviews" (
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"card_id" text NOT NULL,
	"rating" integer NOT NULL,
	"due" date NOT NULL,
	"state" jsonb NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "card_reviews_user_id_course_id_card_id_pk" PRIMARY KEY("user_id","course_id","card_id")
);
--> statement-breakpoint
CREATE TABLE "app"."corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" text NOT NULL,
	"file" text NOT NULL,
	"location" text NOT NULL,
	"text" text NOT NULL,
	"published_at" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."enrollments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"exam_date" date,
	"plan" text,
	"plan_start" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "enrollments_user_id_course_id_unique" UNIQUE("user_id","course_id")
);
--> statement-breakpoint
CREATE TABLE "app"."entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"source" "app"."entitlement_source" NOT NULL,
	"expires" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."plan_progress" (
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"plan" text NOT NULL,
	"day" integer NOT NULL,
	"row" integer NOT NULL,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_progress_user_id_course_id_plan_day_row_pk" PRIMARY KEY("user_id","course_id","plan","day","row")
);
--> statement-breakpoint
CREATE TABLE "app"."profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."question_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"question_id" text NOT NULL,
	"chosen" char(1) NOT NULL,
	"correct" boolean NOT NULL,
	"mode" "app"."attempt_mode" NOT NULL,
	"session_id" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "app"."read_progress" (
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"chapter" integer NOT NULL,
	"section" text NOT NULL,
	"done_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "read_progress_user_id_course_id_section_pk" PRIMARY KEY("user_id","course_id","section")
);
--> statement-breakpoint
CREATE TABLE "app"."sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"course_id" text NOT NULL,
	"kind" "app"."session_kind" NOT NULL,
	"ref" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"score" jsonb
);
