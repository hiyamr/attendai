CREATE TABLE "platform_admin" (
	"user_id" text PRIMARY KEY,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"granted_by" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_audit_log" (
	"id" text PRIMARY KEY,
	"actor_user_id" text,
	"actor_name" text,
	"action" text NOT NULL,
	"organization_id" text,
	"target_type" text NOT NULL,
	"target_id" text,
	"metadata" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "brand_colour" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "logo_data_url" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "kiosk_welcome" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "kiosk_css" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
CREATE INDEX "platform_audit_created_idx" ON "platform_audit_log" ("created_at");--> statement-breakpoint
ALTER TABLE "platform_admin" ADD CONSTRAINT "platform_admin_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;