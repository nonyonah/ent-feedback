ALTER TABLE "feedback" ADD COLUMN "archived_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "feedback_archived_idx" ON "feedback" USING btree ("workspace_id","archived_at");
