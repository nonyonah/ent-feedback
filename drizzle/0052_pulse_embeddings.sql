CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
CREATE TABLE "pulse_embedding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"feedback_id" uuid NOT NULL,
	"model" text NOT NULL,
	"content_hash" text NOT NULL,
	"embedding" vector(1536) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pulse_embedding_feedback_unique" UNIQUE("workspace_id","feedback_id")
);
--> statement-breakpoint
ALTER TABLE "pulse_embedding" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pulse_embedding" ADD CONSTRAINT "pulse_embedding_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pulse_embedding" ADD CONSTRAINT "pulse_embedding_feedback_id_feedback_id_fk" FOREIGN KEY ("feedback_id") REFERENCES "public"."feedback"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pulse_embedding_workspace_model_idx" ON "pulse_embedding" USING btree ("workspace_id","model");