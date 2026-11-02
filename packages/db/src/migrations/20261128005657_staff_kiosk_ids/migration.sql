ALTER TABLE "member_kiosk_pin" ADD COLUMN "staff_code" text;--> statement-breakpoint
CREATE UNIQUE INDEX "member_kiosk_pin_staff_code_idx" ON "member_kiosk_pin" ("organization_id","staff_code");