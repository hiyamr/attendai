CREATE TABLE "member_staff_id" (
	"member_id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Keep the kiosk IDs people already have as their staff IDs.
INSERT INTO "member_staff_id" ("member_id", "organization_id", "staff_id")
SELECT "member_id", "organization_id", "staff_code" FROM "member_kiosk_pin" WHERE "staff_code" IS NOT NULL;--> statement-breakpoint
DROP INDEX "member_kiosk_pin_staff_code_idx";--> statement-breakpoint
ALTER TABLE "member_kiosk_pin" DROP COLUMN "staff_code";--> statement-breakpoint
CREATE UNIQUE INDEX "member_staff_id_org_idx" ON "member_staff_id" ("organization_id","staff_id");--> statement-breakpoint
ALTER TABLE "member_staff_id" ADD CONSTRAINT "member_staff_id_member_id_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "member_staff_id" ADD CONSTRAINT "member_staff_id_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;