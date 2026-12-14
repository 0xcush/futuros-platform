CREATE TABLE "investigacion_intake" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"schema_version" text NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"whatsapp" text NOT NULL,
	"country" text NOT NULL,
	"country_other" text,
	"institution" text NOT NULL,
	"role" text NOT NULL,
	"answers" jsonb NOT NULL,
	"lang" text DEFAULT 'es' NOT NULL,
	"status" "investigacion_status" DEFAULT 'new' NOT NULL,
	"team_notes" text,
	"ip_hash" text,
	"ua_class" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_at" timestamp with time zone,
	CONSTRAINT "investigacion_intake_submission_id_unique" UNIQUE("submission_id")
);
--> statement-breakpoint
CREATE INDEX "investigacion_intake_created_idx" ON "investigacion_intake" USING btree ("created_at" DESC NULLS LAST);