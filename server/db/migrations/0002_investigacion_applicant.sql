CREATE TYPE "public"."investigacion_involvement" AS ENUM('lead', 'support', 'either');--> statement-breakpoint
CREATE TYPE "public"."investigacion_status" AS ENUM('new', 'contacted', 'in_conversation', 'confirmed', 'declined');--> statement-breakpoint
CREATE TABLE "investigacion_applicant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"whatsapp" text NOT NULL,
	"country" text NOT NULL,
	"country_other" text,
	"institution" text NOT NULL,
	"role" text NOT NULL,
	"themes" integer[] NOT NULL,
	"involvement" "investigacion_involvement" NOT NULL,
	"availability" text NOT NULL,
	"note" text,
	"lang" text DEFAULT 'es' NOT NULL,
	"status" "investigacion_status" DEFAULT 'new' NOT NULL,
	"team_notes" text,
	"ip_hash" text,
	"ua_class" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "investigacion_applicant_email_uniq" ON "investigacion_applicant" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "investigacion_applicant_created_idx" ON "investigacion_applicant" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "investigacion_applicant_status_created_idx" ON "investigacion_applicant" USING btree ("status","created_at");