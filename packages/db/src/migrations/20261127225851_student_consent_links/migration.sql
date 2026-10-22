CREATE TABLE "consent_request" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"student_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"replaced_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "consent_record" ADD COLUMN "method" text DEFAULT 'staff' NOT NULL;--> statement-breakpoint
ALTER TABLE "consent_record" ADD COLUMN "notice_version" text;--> statement-breakpoint
CREATE UNIQUE INDEX "consent_request_token_idx" ON "consent_request" ("token_hash");--> statement-breakpoint
CREATE INDEX "consent_request_student_idx" ON "consent_request" ("student_id");--> statement-breakpoint
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "consent_request" ADD CONSTRAINT "consent_request_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;