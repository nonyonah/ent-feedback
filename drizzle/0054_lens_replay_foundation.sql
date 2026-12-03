CREATE TABLE "lens_replays" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"lens_report_id" uuid,
	"uploaded_by_user_id" uuid,
	"guest_actor_id" uuid,
	"object_key" text NOT NULL,
	"bytes_compressed" integer NOT NULL,
	"duration_ms" integer NOT NULL,
	"event_count" integer NOT NULL,
	"recorder_version" text NOT NULL,
	"masking_profile" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lens_replays_report_unique" UNIQUE("workspace_id","lens_report_id"),
	CONSTRAINT "lens_replays_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "lens_replays_status_check" CHECK (("lens_replays"."status" = 'pending' and "lens_replays"."lens_report_id" is null) or ("lens_replays"."status" = 'linked' and "lens_replays"."lens_report_id" is not null)),
	CONSTRAINT "lens_replays_size_check" CHECK ("lens_replays"."bytes_compressed" between 1 and 2000000),
	CONSTRAINT "lens_replays_duration_check" CHECK ("lens_replays"."duration_ms" between 0 and 40000),
	CONSTRAINT "lens_replays_event_count_check" CHECK ("lens_replays"."event_count" between 1 and 100000),
	CONSTRAINT "lens_replays_version_check" CHECK (length("lens_replays"."recorder_version") between 1 and 64 and length("lens_replays"."masking_profile") between 1 and 64),
	CONSTRAINT "lens_replays_object_scope_check" CHECK ("lens_replays"."object_key" = 'lens/' || "lens_replays"."workspace_id"::text || '/' || "lens_replays"."id"::text || '.json.gz')
);
--> statement-breakpoint
ALTER TABLE "lens_replays" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lens_reports" ADD COLUMN "reporter_name" text;--> statement-breakpoint
ALTER TABLE "lens_reports" ADD COLUMN "visitor_label" text;--> statement-breakpoint
ALTER TABLE "lens_settings" ADD COLUMN "replay_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lens_settings" ADD COLUMN "replay_default_checked" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lens_settings" ADD COLUMN "replay_retention_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "lens_replays" ADD CONSTRAINT "lens_replays_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lens_replays" ADD CONSTRAINT "lens_replays_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lens_replays" ADD CONSTRAINT "lens_replays_guest_actor_id_guest_actors_id_fk" FOREIGN KEY ("guest_actor_id") REFERENCES "public"."guest_actors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lens_replays" ADD CONSTRAINT "lens_replays_lens_report_id_workspace_id_lens_reports_id_workspace_id_fk" FOREIGN KEY ("lens_report_id","workspace_id") REFERENCES "public"."lens_reports"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lens_replays_workspace_expiry_idx" ON "lens_replays" USING btree ("workspace_id","expires_at");--> statement-breakpoint
ALTER TABLE "lens_reports" ADD CONSTRAINT "lens_reports_reporter_name_check" CHECK ("lens_reports"."reporter_name" is null or length("lens_reports"."reporter_name") <= 80);--> statement-breakpoint
ALTER TABLE "lens_reports" ADD CONSTRAINT "lens_reports_visitor_label_check" CHECK ("lens_reports"."visitor_label" is null or "lens_reports"."visitor_label" ~ '^[0-9a-f]{4}$');--> statement-breakpoint
ALTER TABLE "lens_settings" ADD CONSTRAINT "lens_settings_replay_retention_check" CHECK ("lens_settings"."replay_retention_days" between 1 and 365);