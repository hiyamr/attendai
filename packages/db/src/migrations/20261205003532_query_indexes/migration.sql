ALTER TABLE "organization" DROP CONSTRAINT "organization_slug_key";--> statement-breakpoint
DROP INDEX "device_org_idx";--> statement-breakpoint
DROP INDEX "class_group_org_idx";--> statement-breakpoint
CREATE INDEX "attendance_event_session_student_idx" ON "attendance_event" ("session_id","student_id");