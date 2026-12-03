CREATE TABLE "pulse_cluster_member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"cluster_id" uuid NOT NULL,
	"feedback_id" uuid,
	"lens_report_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pulse_cluster_member_feedback_unique" UNIQUE("workspace_id","cluster_id","feedback_id"),
	CONSTRAINT "pulse_cluster_member_lens_unique" UNIQUE("workspace_id","cluster_id","lens_report_id"),
	CONSTRAINT "pulse_cluster_member_source_check" CHECK (num_nonnulls("pulse_cluster_member"."feedback_id","pulse_cluster_member"."lens_report_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "pulse_cluster_member" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pulse_cluster" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pulse_cluster_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "pulse_cluster_fingerprint_unique" UNIQUE("workspace_id","fingerprint")
);
--> statement-breakpoint
ALTER TABLE "pulse_cluster" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pulse_digest" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"payload" jsonb NOT NULL,
	"rendered" text DEFAULT '' NOT NULL,
	"prompt_version" text NOT NULL,
	"model" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pulse_digest_id_workspace_unique" UNIQUE("id","workspace_id"),
	CONSTRAINT "pulse_digest_status_check" CHECK ("pulse_digest"."status" in ('pending','completed','failed'))
);
--> statement-breakpoint
ALTER TABLE "pulse_digest" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pulse_llm_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"digest_id" uuid NOT NULL,
	"month" text NOT NULL,
	"tokens" integer NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"status" text DEFAULT 'reserved' NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pulse_llm_log_month_check" CHECK ("pulse_llm_log"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "pulse_llm_log_tokens_check" CHECK ("pulse_llm_log"."tokens" >= 0 and ("pulse_llm_log"."input_tokens" is null or "pulse_llm_log"."input_tokens" >= 0) and ("pulse_llm_log"."output_tokens" is null or "pulse_llm_log"."output_tokens" >= 0)),
	CONSTRAINT "pulse_llm_log_status_check" CHECK ("pulse_llm_log"."status" in ('reserved','completed','failed'))
);
--> statement-breakpoint
ALTER TABLE "pulse_llm_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pulse_override" (
	"workspace_id" uuid NOT NULL,
	"cluster_id" uuid NOT NULL,
	"effort" integer DEFAULT 2 NOT NULL,
	"blocking" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pulse_override_workspace_id_cluster_id_pk" PRIMARY KEY("workspace_id","cluster_id"),
	CONSTRAINT "pulse_override_effort_check" CHECK ("pulse_override"."effort" in (1,2,3))
);
--> statement-breakpoint
ALTER TABLE "pulse_override" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pulse_score_snapshot" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"cluster_id" uuid NOT NULL,
	"score" double precision NOT NULL,
	"inputs" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pulse_score_snapshot" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "lens_reports" ADD COLUMN "reporter_key" text;--> statement-breakpoint
ALTER TABLE "workspace_ai_settings" ADD COLUMN "pulse_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "lens_reports" ADD CONSTRAINT "lens_reports_id_workspace_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "pulse_cluster_member" ADD CONSTRAINT "pulse_cluster_member_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_cluster_member" ADD CONSTRAINT "pulse_cluster_member_cluster_id_workspace_id_pulse_cluster_id_workspace_id_fk" FOREIGN KEY ("cluster_id","workspace_id") REFERENCES "public"."pulse_cluster"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_cluster_member" ADD CONSTRAINT "pulse_cluster_member_feedback_id_workspace_id_feedback_id_workspace_id_fk" FOREIGN KEY ("feedback_id","workspace_id") REFERENCES "public"."feedback"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_cluster_member" ADD CONSTRAINT "pulse_cluster_member_lens_report_id_workspace_id_lens_reports_id_workspace_id_fk" FOREIGN KEY ("lens_report_id","workspace_id") REFERENCES "public"."lens_reports"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_cluster" ADD CONSTRAINT "pulse_cluster_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_digest" ADD CONSTRAINT "pulse_digest_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_llm_log" ADD CONSTRAINT "pulse_llm_log_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_llm_log" ADD CONSTRAINT "pulse_llm_log_digest_id_workspace_id_pulse_digest_id_workspace_id_fk" FOREIGN KEY ("digest_id","workspace_id") REFERENCES "public"."pulse_digest"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_override" ADD CONSTRAINT "pulse_override_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_override" ADD CONSTRAINT "pulse_override_cluster_id_workspace_id_pulse_cluster_id_workspace_id_fk" FOREIGN KEY ("cluster_id","workspace_id") REFERENCES "public"."pulse_cluster"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_score_snapshot" ADD CONSTRAINT "pulse_score_snapshot_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_score_snapshot" ADD CONSTRAINT "pulse_score_snapshot_cluster_id_workspace_id_pulse_cluster_id_workspace_id_fk" FOREIGN KEY ("cluster_id","workspace_id") REFERENCES "public"."pulse_cluster"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pulse_digest_workspace_created_idx" ON "pulse_digest" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "pulse_llm_log_workspace_month_idx" ON "pulse_llm_log" USING btree ("workspace_id","month");--> statement-breakpoint
CREATE INDEX "pulse_score_snapshot_cluster_created_idx" ON "pulse_score_snapshot" USING btree ("workspace_id","cluster_id","created_at");--> statement-breakpoint
ALTER TABLE "lens_reports" ADD CONSTRAINT "lens_reports_reporter_key_check" CHECK ("lens_reports"."reporter_key" is null or "lens_reports"."reporter_key" ~ '^[0-9a-f]{64}$');