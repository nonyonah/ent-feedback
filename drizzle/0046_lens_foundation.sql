CREATE TABLE "lens_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"feedback_id" uuid NOT NULL,
	"page_url" text NOT NULL,
	"page_path" text NOT NULL,
	"viewport_w" integer NOT NULL,
	"viewport_h" integer NOT NULL,
	"user_agent" text,
	"selector" text,
	"element_text" text,
	"element_box" jsonb,
	"release" text,
	"console_errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"network_failures" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fingerprint" text NOT NULL,
	"consent_technical" boolean DEFAULT false NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lens_reports_viewport_check" CHECK ("lens_reports"."viewport_w" between 1 and 10000 and "lens_reports"."viewport_h" between 1 and 10000),
	CONSTRAINT "lens_reports_page_url_length_check" CHECK (length("lens_reports"."page_url") between 1 and 2048),
	CONSTRAINT "lens_reports_page_path_length_check" CHECK (length("lens_reports"."page_path") between 1 and 512),
	CONSTRAINT "lens_reports_selector_length_check" CHECK ("lens_reports"."selector" is null or length("lens_reports"."selector") <= 500),
	CONSTRAINT "lens_reports_element_text_length_check" CHECK ("lens_reports"."element_text" is null or length("lens_reports"."element_text") <= 300),
	CONSTRAINT "lens_reports_release_length_check" CHECK ("lens_reports"."release" is null or length("lens_reports"."release") <= 64),
	CONSTRAINT "lens_reports_user_agent_length_check" CHECK ("lens_reports"."user_agent" is null or length("lens_reports"."user_agent") <= 512),
	CONSTRAINT "lens_reports_console_errors_check" CHECK (jsonb_typeof("lens_reports"."console_errors") = 'array' and jsonb_array_length("lens_reports"."console_errors") <= 20),
	CONSTRAINT "lens_reports_network_failures_check" CHECK (jsonb_typeof("lens_reports"."network_failures") = 'array' and jsonb_array_length("lens_reports"."network_failures") <= 20),
	CONSTRAINT "lens_reports_fingerprint_check" CHECK (length("lens_reports"."fingerprint") = 64)
);
--> statement-breakpoint
ALTER TABLE "lens_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "lens_settings" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"screenshot_enabled" boolean DEFAULT true NOT NULL,
	"console_enabled" boolean DEFAULT true NOT NULL,
	"network_enabled" boolean DEFAULT true NOT NULL,
	"mask_selectors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"retention_days" integer DEFAULT 90 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lens_settings_retention_check" CHECK ("lens_settings"."retention_days" between 1 and 365),
	CONSTRAINT "lens_settings_mask_selectors_check" CHECK (jsonb_typeof("lens_settings"."mask_selectors") = 'array' and jsonb_array_length("lens_settings"."mask_selectors") <= 50)
);
--> statement-breakpoint
ALTER TABLE "lens_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lens_reports" ADD CONSTRAINT "lens_reports_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lens_reports" ADD CONSTRAINT "lens_reports_feedback_fk" FOREIGN KEY ("feedback_id","workspace_id") REFERENCES "public"."feedback"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lens_settings" ADD CONSTRAINT "lens_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lens_reports_workspace_created_at_idx" ON "lens_reports" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "lens_reports_workspace_fingerprint_idx" ON "lens_reports" USING btree ("workspace_id","fingerprint");--> statement-breakpoint
CREATE INDEX "lens_reports_expires_at_idx" ON "lens_reports" USING btree ("expires_at");