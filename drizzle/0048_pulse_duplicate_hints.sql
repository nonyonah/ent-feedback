CREATE TABLE "pulse_duplicate_hint" (
	"workspace_id" uuid NOT NULL,
	"source_feedback_id" uuid NOT NULL,
	"target_feedback_id" uuid NOT NULL,
	"source_updated_at" timestamp with time zone NOT NULL,
	"target_updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pulse_duplicate_hint_workspace_id_source_feedback_id_target_feedback_id_pk" PRIMARY KEY("workspace_id","source_feedback_id","target_feedback_id"),
	CONSTRAINT "pulse_duplicate_hint_not_self_check" CHECK ("pulse_duplicate_hint"."source_feedback_id" <> "pulse_duplicate_hint"."target_feedback_id")
);
--> statement-breakpoint
ALTER TABLE "pulse_duplicate_hint" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pulse_duplicate_hint" ADD CONSTRAINT "pulse_duplicate_hint_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_duplicate_hint" ADD CONSTRAINT "pulse_duplicate_hint_source_feedback_id_workspace_id_feedback_id_workspace_id_fk" FOREIGN KEY ("source_feedback_id","workspace_id") REFERENCES "public"."feedback"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_duplicate_hint" ADD CONSTRAINT "pulse_duplicate_hint_target_feedback_id_workspace_id_feedback_id_workspace_id_fk" FOREIGN KEY ("target_feedback_id","workspace_id") REFERENCES "public"."feedback"("id","workspace_id") ON DELETE cascade ON UPDATE no action;