CREATE TABLE "face_key_wrap" (
	"organization_id" text NOT NULL,
	"student_id" text,
	"device_id" text,
	"blob_version" text NOT NULL,
	"ephemeral" text NOT NULL,
	"sealed" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "face_key_wrap_pk" PRIMARY KEY("student_id","device_id")
);
--> statement-breakpoint
CREATE TABLE "face_template_blob" (
	"organization_id" text NOT NULL,
	"student_id" text PRIMARY KEY,
	"version" text NOT NULL,
	"nonce" text NOT NULL,
	"ciphertext" text NOT NULL,
	"source_device_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "consent_record" ADD COLUMN "covers_sharing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "sharing_public_key" text;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "sharing_approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "device" ADD COLUMN "sharing_approved_by" text;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "face_sharing_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "face_sharing_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "face_sharing_confirmed_by" text;--> statement-breakpoint
ALTER TABLE "student" ADD COLUMN "consent_covers_sharing" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "face_key_wrap_device_idx" ON "face_key_wrap" ("device_id");--> statement-breakpoint
CREATE INDEX "face_template_blob_org_idx" ON "face_template_blob" ("organization_id");--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_sharing_approved_by_user_id_fkey" FOREIGN KEY ("sharing_approved_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "face_key_wrap" ADD CONSTRAINT "face_key_wrap_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "face_key_wrap" ADD CONSTRAINT "face_key_wrap_student_id_face_template_blob_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "face_template_blob"("student_id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "face_key_wrap" ADD CONSTRAINT "face_key_wrap_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "face_template_blob" ADD CONSTRAINT "face_template_blob_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "face_template_blob" ADD CONSTRAINT "face_template_blob_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_face_sharing_confirmed_by_user_id_fkey" FOREIGN KEY ("face_sharing_confirmed_by") REFERENCES "user"("id") ON DELETE SET NULL;