CREATE TABLE "organization_mail_settings" (
	"organization_id" text PRIMARY KEY,
	"enabled" boolean DEFAULT false NOT NULL,
	"host" text NOT NULL,
	"port" integer DEFAULT 587 NOT NULL,
	"security" text DEFAULT 'starttls' NOT NULL,
	"username" text,
	"password_nonce" text,
	"password_ciphertext" text,
	"from_name" text,
	"from_address" text NOT NULL,
	"reply_to" text,
	"last_test_at" timestamp with time zone,
	"last_test_error" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_mail_settings" ADD CONSTRAINT "organization_mail_settings_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "organization_mail_settings" ADD CONSTRAINT "organization_mail_settings_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;