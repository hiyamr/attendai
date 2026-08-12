CREATE TABLE "api_rate_limit" (
	"key" text PRIMARY KEY,
	"window_start" timestamp with time zone NOT NULL,
	"count" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_correction" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"record_id" text NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "attendance_event" (
	"id" text PRIMARY KEY,
	"event_id" uuid NOT NULL UNIQUE,
	"organization_id" text NOT NULL,
	"device_id" text NOT NULL,
	"session_id" text NOT NULL,
	"student_id" text NOT NULL,
	"method" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"clock_offset_ms" integer DEFAULT 0 NOT NULL,
	"corrected_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload_hash" text NOT NULL,
	"grant_id" text,
	"actor_member_id" text,
	"outcome" text NOT NULL,
	"status" text,
	"reason" text,
	"recovered" boolean DEFAULT false NOT NULL,
	"review_decision" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"review_note" text
);
--> statement-breakpoint
CREATE TABLE "attendance_record" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"session_id" text NOT NULL,
	"student_id" text NOT NULL,
	"status" text NOT NULL,
	"method" text,
	"checked_in_at" timestamp with time zone,
	"source" text NOT NULL,
	"manually_overridden" boolean DEFAULT false NOT NULL,
	"device_id" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attendance_record_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "attendance_record_session_student_uq" UNIQUE("session_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"actor_name" text,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text,
	"metadata" jsonb DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "class_session" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"group_id" text,
	"schedule_id" text,
	"occurrence_date" date,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"late_threshold_minutes" integer NOT NULL,
	"window_opens_at" timestamp with time zone NOT NULL,
	"window_closes_at" timestamp with time zone NOT NULL,
	"device_id" text,
	"notes" text,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_session_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "class_session_occurrence_uq" UNIQUE("schedule_id","occurrence_date")
);
--> statement-breakpoint
CREATE TABLE "consent_record" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"student_id" text NOT NULL,
	"kind" text DEFAULT 'biometric' NOT NULL,
	"action" text NOT NULL,
	"evidence" text,
	"recorded_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dev_mailbox" (
	"id" text PRIMARY KEY,
	"to" text NOT NULL,
	"subject" text NOT NULL,
	"category" text NOT NULL,
	"text" text NOT NULL,
	"html" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"credential_hash" text NOT NULL UNIQUE,
	"platform" text,
	"software_version" text,
	"models" jsonb DEFAULT '{}' NOT NULL,
	"last_seen_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"pending_count" integer DEFAULT 0 NOT NULL,
	"quarantined_count" integer DEFAULT 0 NOT NULL,
	"camera_status" text,
	"camera_name" text,
	"clock_trusted" boolean DEFAULT true NOT NULL,
	"offline_grant_hours" integer,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"paired_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_org_id_uq" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "device_grant" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"device_id" text NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "device_group" (
	"organization_id" text NOT NULL,
	"device_id" text,
	"group_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_group_pk" PRIMARY KEY("device_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "device_pairing_code" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"code_hash" text NOT NULL UNIQUE,
	"device_name" text,
	"group_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"device_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_recovery_code" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"device_id" text NOT NULL,
	"code_hash" text NOT NULL UNIQUE,
	"created_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"uploaded_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "class_group" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"colour" text DEFAULT 'moss' NOT NULL,
	"late_threshold_minutes" integer,
	"window_opens_minutes_before" integer,
	"window_closes_minutes_after" integer,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "class_group_org_id_uq" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "group_member" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"group_id" text NOT NULL,
	"student_id" text NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "group_tutor" (
	"organization_id" text NOT NULL,
	"group_id" text,
	"member_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_tutor_pk" PRIMARY KEY("group_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "member_kiosk_pin" (
	"member_id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"offline_verifier" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"href" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_settings" (
	"organization_id" text PRIMARY KEY,
	"timezone" text DEFAULT 'Europe/London' NOT NULL,
	"late_threshold_minutes" integer DEFAULT 10 NOT NULL,
	"window_opens_minutes_before" integer DEFAULT 15 NOT NULL,
	"window_closes_minutes_after" integer DEFAULT 45 NOT NULL,
	"check_in_face" boolean DEFAULT true NOT NULL,
	"check_in_pin" boolean DEFAULT true NOT NULL,
	"check_in_manual" boolean DEFAULT true NOT NULL,
	"biometric_enabled" boolean DEFAULT false NOT NULL,
	"liveness_enabled" boolean DEFAULT false NOT NULL,
	"face_threshold" real,
	"offline_grant_hours" integer DEFAULT 72 NOT NULL,
	"event_retention_days" integer DEFAULT 365 NOT NULL,
	"audit_retention_days" integer DEFAULT 730 NOT NULL,
	"attention_minimum_rate" real DEFAULT 0.8 NOT NULL,
	"attention_consecutive_absences" integer DEFAULT 3 NOT NULL,
	"onboarding" jsonb DEFAULT '{"completed":[],"skipped":[],"dismissedAt":null}' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "schedule" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"group_id" text NOT NULL,
	"title" text,
	"weekdays" integer[] NOT NULL,
	"start_time" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"timezone" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date,
	"device_id" text,
	"late_threshold_minutes" integer,
	"materialised_until" timestamp with time zone,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "schedule_org_id_uq" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "session_attendee" (
	"organization_id" text NOT NULL,
	"session_id" text,
	"student_id" text,
	"source" text DEFAULT 'group' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_attendee_pk" PRIMARY KEY("session_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "student" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"code" text NOT NULL,
	"given_name" text NOT NULL,
	"family_name" text NOT NULL,
	"email" text,
	"notes" text,
	"biometric_consent" boolean DEFAULT false NOT NULL,
	"consent_updated_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_org_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "student_org_code_uq" UNIQUE("organization_id","code")
);
--> statement-breakpoint
CREATE TABLE "student_enrolment" (
	"organization_id" text NOT NULL,
	"student_id" text,
	"device_id" text,
	"model_id" text NOT NULL,
	"enrolled_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "student_enrolment_pk" PRIMARY KEY("device_id","student_id")
);
--> statement-breakpoint
CREATE TABLE "student_pin" (
	"student_id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"server_hash" text NOT NULL,
	"offline_verifier" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"set_by" text,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_preference" (
	"user_id" text PRIMARY KEY,
	"theme" text DEFAULT 'system' NOT NULL,
	"email_review_queue" boolean DEFAULT true NOT NULL,
	"email_device_changes" boolean DEFAULT true NOT NULL,
	"in_app_review_queue" boolean DEFAULT true NOT NULL,
	"in_app_device_changes" boolean DEFAULT true NOT NULL,
	"in_app_member_changes" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "account" (
	"id" text PRIMARY KEY,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp,
	"refresh_token_expires_at" timestamp,
	"scope" text,
	"password" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitation" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"inviter_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member" (
	"id" text PRIMARY KEY,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"slug" text NOT NULL UNIQUE,
	"logo" text,
	"created_at" timestamp NOT NULL,
	"metadata" text
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY,
	"key" text NOT NULL UNIQUE,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY,
	"expires_at" timestamp NOT NULL,
	"token" text NOT NULL UNIQUE,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	"active_organization_id" text
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "verification" (
	"id" text PRIMARY KEY,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "attendance_correction_record_idx" ON "attendance_correction" ("record_id");--> statement-breakpoint
CREATE INDEX "attendance_event_org_received_idx" ON "attendance_event" ("organization_id","received_at");--> statement-breakpoint
CREATE INDEX "attendance_event_review_idx" ON "attendance_event" ("organization_id","outcome");--> statement-breakpoint
CREATE INDEX "attendance_record_student_idx" ON "attendance_record" ("student_id");--> statement-breakpoint
CREATE INDEX "audit_log_org_created_idx" ON "audit_log" ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_entity_idx" ON "audit_log" ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "class_session_org_starts_idx" ON "class_session" ("organization_id","starts_at");--> statement-breakpoint
CREATE INDEX "class_session_group_idx" ON "class_session" ("group_id","starts_at");--> statement-breakpoint
CREATE INDEX "consent_record_student_idx" ON "consent_record" ("student_id","created_at");--> statement-breakpoint
CREATE INDEX "device_org_idx" ON "device" ("organization_id");--> statement-breakpoint
CREATE INDEX "device_grant_device_idx" ON "device_grant" ("device_id","issued_at");--> statement-breakpoint
CREATE INDEX "class_group_org_idx" ON "class_group" ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_member_active_uq" ON "group_member" ("group_id","student_id") WHERE left_at is null;--> statement-breakpoint
CREATE INDEX "group_member_student_idx" ON "group_member" ("student_id");--> statement-breakpoint
CREATE INDEX "group_tutor_member_idx" ON "group_tutor" ("member_id");--> statement-breakpoint
CREATE INDEX "notification_user_idx" ON "notification" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "session_attendee_student_idx" ON "session_attendee" ("student_id");--> statement-breakpoint
CREATE INDEX "student_org_name_idx" ON "student" ("organization_id","family_name","given_name");--> statement-breakpoint
CREATE INDEX "account_userId_idx" ON "account" ("user_id");--> statement-breakpoint
CREATE INDEX "invitation_organizationId_idx" ON "invitation" ("organization_id");--> statement-breakpoint
CREATE INDEX "invitation_email_idx" ON "invitation" ("email");--> statement-breakpoint
CREATE INDEX "member_organizationId_idx" ON "member" ("organization_id");--> statement-breakpoint
CREATE INDEX "member_userId_idx" ON "member" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_slug_uidx" ON "organization" ("slug");--> statement-breakpoint
CREATE INDEX "session_userId_idx" ON "session" ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "verification" ("identifier");--> statement-breakpoint
ALTER TABLE "attendance_correction" ADD CONSTRAINT "attendance_correction_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_correction" ADD CONSTRAINT "attendance_correction_actor_user_id_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "attendance_correction" ADD CONSTRAINT "attendance_correction_record_fk" FOREIGN KEY ("organization_id","record_id") REFERENCES "attendance_record"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_session_fk" FOREIGN KEY ("organization_id","session_id") REFERENCES "class_session"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_event" ADD CONSTRAINT "attendance_event_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_updated_by_user_id_fkey" FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_session_fk" FOREIGN KEY ("organization_id","session_id") REFERENCES "class_session"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "attendance_record" ADD CONSTRAINT "attendance_record_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_group_fk" FOREIGN KEY ("organization_id","group_id") REFERENCES "class_group"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_schedule_fk" FOREIGN KEY ("organization_id","schedule_id") REFERENCES "schedule"("organization_id","id");--> statement-breakpoint
ALTER TABLE "class_session" ADD CONSTRAINT "class_session_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id");--> statement-breakpoint
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "consent_record" ADD CONSTRAINT "consent_record_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_revoked_by_user_id_fkey" FOREIGN KEY ("revoked_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "device" ADD CONSTRAINT "device_paired_by_user_id_fkey" FOREIGN KEY ("paired_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "device_grant" ADD CONSTRAINT "device_grant_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_grant" ADD CONSTRAINT "device_grant_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_group" ADD CONSTRAINT "device_group_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_group" ADD CONSTRAINT "device_group_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_group" ADD CONSTRAINT "device_group_group_fk" FOREIGN KEY ("organization_id","group_id") REFERENCES "class_group"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_pairing_code" ADD CONSTRAINT "device_pairing_code_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_pairing_code" ADD CONSTRAINT "device_pairing_code_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "device_recovery_code" ADD CONSTRAINT "device_recovery_code_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "device_recovery_code" ADD CONSTRAINT "device_recovery_code_created_by_user_id_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "device_recovery_code" ADD CONSTRAINT "device_recovery_code_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "class_group" ADD CONSTRAINT "class_group_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_group_fk" FOREIGN KEY ("organization_id","group_id") REFERENCES "class_group"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_member" ADD CONSTRAINT "group_member_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_tutor" ADD CONSTRAINT "group_tutor_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_tutor" ADD CONSTRAINT "group_tutor_member_id_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "group_tutor" ADD CONSTRAINT "group_tutor_group_fk" FOREIGN KEY ("organization_id","group_id") REFERENCES "class_group"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "member_kiosk_pin" ADD CONSTRAINT "member_kiosk_pin_member_id_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "member_kiosk_pin" ADD CONSTRAINT "member_kiosk_pin_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_group_fk" FOREIGN KEY ("organization_id","group_id") REFERENCES "class_group"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "schedule" ADD CONSTRAINT "schedule_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id");--> statement-breakpoint
ALTER TABLE "session_attendee" ADD CONSTRAINT "session_attendee_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session_attendee" ADD CONSTRAINT "session_attendee_session_fk" FOREIGN KEY ("organization_id","session_id") REFERENCES "class_session"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session_attendee" ADD CONSTRAINT "session_attendee_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "student" ADD CONSTRAINT "student_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "student_enrolment" ADD CONSTRAINT "student_enrolment_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "student_enrolment" ADD CONSTRAINT "student_enrolment_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "student_enrolment" ADD CONSTRAINT "student_enrolment_device_fk" FOREIGN KEY ("organization_id","device_id") REFERENCES "device"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "student_pin" ADD CONSTRAINT "student_pin_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "student_pin" ADD CONSTRAINT "student_pin_set_by_user_id_fkey" FOREIGN KEY ("set_by") REFERENCES "user"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "student_pin" ADD CONSTRAINT "student_pin_student_fk" FOREIGN KEY ("organization_id","student_id") REFERENCES "student"("organization_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "user_preference" ADD CONSTRAINT "user_preference_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "account" ADD CONSTRAINT "account_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "invitation" ADD CONSTRAINT "invitation_inviter_id_user_id_fkey" FOREIGN KEY ("inviter_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_organization_id_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organization"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE;