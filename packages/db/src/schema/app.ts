import { GROUP_COLOURS } from "@attendai/shared/branding";
import { sql } from "drizzle-orm";
import {
	boolean,
	date,
	foreignKey,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	real,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

import { member, organization, user } from "./auth";

const id = () =>
	text("id")
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID());
const orgId = () =>
	text("organization_id")
		.notNull()
		.references(() => organization.id, { onDelete: "cascade" });
const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => tstz("created_at").defaultNow().notNull();
const updatedAt = () =>
	tstz("updated_at")
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull();

export type OnboardingState = {
	completed: string[];
	skipped: string[];
	dismissedAt: string | null;
};

export const organizationSettings = pgTable("organization_settings", {
	organizationId: text("organization_id")
		.primaryKey()
		.references(() => organization.id, { onDelete: "cascade" }),
	timezone: text("timezone").notNull().default("Europe/London"),
	lateThresholdMinutes: integer("late_threshold_minutes").notNull().default(10),
	windowOpensMinutesBefore: integer("window_opens_minutes_before").notNull().default(15),
	windowClosesMinutesAfter: integer("window_closes_minutes_after").notNull().default(45),
	checkInFace: boolean("check_in_face").notNull().default(true),
	checkInPin: boolean("check_in_pin").notNull().default(true),
	checkInManual: boolean("check_in_manual").notNull().default(true),
	biometricEnabled: boolean("biometric_enabled").notNull().default(false),
	livenessEnabled: boolean("liveness_enabled").notNull().default(false),
	faceThreshold: real("face_threshold"),
	offlineGrantHours: integer("offline_grant_hours").notNull().default(72),
	eventRetentionDays: integer("event_retention_days").notNull().default(365),
	auditRetentionDays: integer("audit_retention_days").notNull().default(730),
	attentionMinimumRate: real("attention_minimum_rate").notNull().default(0.8),
	attentionConsecutiveAbsences: integer("attention_consecutive_absences").notNull().default(3),
	onboarding: jsonb("onboarding")
		.$type<OnboardingState>()
		.notNull()
		.default({ completed: [], skipped: [], dismissedAt: null }),
	// Branding. The logo is a small PNG, JPEG or WebP stored as a data URL so kiosks can show it offline.
	brandColour: text("brand_colour"),
	logoDataUrl: text("logo_data_url"),
	kioskWelcome: text("kiosk_welcome"),
	// Checked and cleaned on save; only applied inside the kiosk page.
	kioskCss: text("kiosk_css"),
	/** The rest of the organisation theme: colours, fonts, corner style, app name, extra logos. */
	theme: jsonb("theme").$type<Record<string, unknown>>().notNull().default({}),
	// Set by a platform administrator. Members can't use the app and devices stop syncing while set.
	suspendedAt: tstz("suspended_at"),
	suspendedReason: text("suspended_reason"),
	/**
	 * Face templates shared, end-to-end encrypted, between the organisation's approved kiosks.
	 * Off until an owner or admin confirms their impact assessment covers it.
	 */
	faceSharingEnabled: boolean("face_sharing_enabled").notNull().default(false),
	faceSharingConfirmedAt: tstz("face_sharing_confirmed_at"),
	faceSharingConfirmedBy: text("face_sharing_confirmed_by").references(() => user.id, {
		onDelete: "set null",
	}),
	updatedAt: updatedAt(),
});

export const userPreference = pgTable("user_preference", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	theme: text("theme").notNull().default("system"),
	emailReviewQueue: boolean("email_review_queue").notNull().default(true),
	emailDeviceChanges: boolean("email_device_changes").notNull().default(true),
	inAppReviewQueue: boolean("in_app_review_queue").notNull().default(true),
	inAppDeviceChanges: boolean("in_app_device_changes").notNull().default(true),
	inAppMemberChanges: boolean("in_app_member_changes").notNull().default(true),
	updatedAt: updatedAt(),
});

export const student = pgTable(
	"student",
	{
		id: id(),
		organizationId: orgId(),
		code: text("code").notNull(),
		givenName: text("given_name").notNull(),
		familyName: text("family_name").notNull(),
		email: text("email"),
		notes: text("notes"),
		biometricConsent: boolean("biometric_consent").notNull().default(false),
		/** Their current consent also covers using their face template on the organisation's other kiosks. */
		consentCoversSharing: boolean("consent_covers_sharing").notNull().default(false),
		consentUpdatedAt: tstz("consent_updated_at"),
		archivedAt: tstz("archived_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		unique("student_org_id_uq").on(t.organizationId, t.id),
		unique("student_org_code_uq").on(t.organizationId, t.code),
		index("student_org_name_idx").on(t.organizationId, t.familyName, t.givenName),
	],
);

export const studentPin = pgTable(
	"student_pin",
	{
		studentId: text("student_id").primaryKey(),
		organizationId: orgId(),
		serverHash: text("server_hash").notNull(),
		offlineVerifier: text("offline_verifier").notNull(),
		version: integer("version").notNull().default(1),
		setBy: text("set_by").references(() => user.id, { onDelete: "set null" }),
		setAt: tstz("set_at").defaultNow().notNull(),
	},
	(t) => [
		foreignKey({
			name: "student_pin_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
	],
);

/** A staff member's kiosk passphrase, as a one-way hash. They sign in with it and their staff ID. */
export const memberKioskPin = pgTable("member_kiosk_pin", {
	memberId: text("member_id")
		.primaryKey()
		.references(() => member.id, { onDelete: "cascade" }),
	organizationId: orgId(),
	offlineVerifier: text("offline_verifier").notNull(),
	version: integer("version").notNull().default(1),
	updatedAt: updatedAt(),
});

/** Every member's staff ID: assigned once, unique within the organisation, and never changed. */
export const memberStaffId = pgTable(
	"member_staff_id",
	{
		memberId: text("member_id")
			.primaryKey()
			.references(() => member.id, { onDelete: "cascade" }),
		organizationId: orgId(),
		staffId: text("staff_id").notNull(),
		createdAt: createdAt(),
	},
	(t) => [uniqueIndex("member_staff_id_org_idx").on(t.organizationId, t.staffId)],
);

export const consentRecord = pgTable(
	"consent_record",
	{
		id: id(),
		organizationId: orgId(),
		studentId: text("student_id").notNull(),
		/** biometric: face check-in itself. sharing: using the template on the organisation's other kiosks. */
		kind: text("kind", { enum: ["biometric", "sharing"] })
			.notNull()
			.default("biometric"),
		action: text("action", { enum: ["granted", "withdrawn"] }).notNull(),
		evidence: text("evidence"),
		/** student_link: the student's own action on their consent link. paper_form: staff recorded a signed form. */
		method: text("method", { enum: ["student_link", "paper_form", "staff"] })
			.notNull()
			.default("staff"),
		/** The version of the consent notice the student saw, for student_link consent. */
		noticeVersion: text("notice_version"),
		/** The consent given also covers the organisation's other kiosks. */
		coversSharing: boolean("covers_sharing").notNull().default(false),
		recordedBy: text("recorded_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [
		foreignKey({
			name: "consent_record_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		index("consent_record_student_idx").on(t.studentId, t.createdAt),
	],
);

export const device = pgTable(
	"device",
	{
		id: id(),
		organizationId: orgId(),
		name: text("name").notNull(),
		status: text("status", { enum: ["active", "revoked"] })
			.notNull()
			.default("active"),
		credentialHash: text("credential_hash").notNull().unique(),
		platform: text("platform"),
		softwareVersion: text("software_version"),
		models: jsonb("models").$type<Record<string, string>>().notNull().default({}),
		lastSeenAt: tstz("last_seen_at"),
		lastSyncAt: tstz("last_sync_at"),
		pendingCount: integer("pending_count").notNull().default(0),
		quarantinedCount: integer("quarantined_count").notNull().default(0),
		cameraStatus: text("camera_status"),
		cameraName: text("camera_name"),
		clockTrusted: boolean("clock_trusted").notNull().default(true),
		offlineGrantHours: integer("offline_grant_hours"),
		/** X25519 public key the kiosk receives shared face templates with. Its private key never leaves it. */
		sharingPublicKey: text("sharing_public_key"),
		sharingApprovedAt: tstz("sharing_approved_at"),
		sharingApprovedBy: text("sharing_approved_by").references(() => user.id, { onDelete: "set null" }),
		revokedAt: tstz("revoked_at"),
		revokedBy: text("revoked_by").references(() => user.id, { onDelete: "set null" }),
		pairedBy: text("paired_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		// Also serves lookups by organisation alone.
		unique("device_org_id_uq").on(t.organizationId, t.id),
	],
);

export const studentEnrolment = pgTable(
	"student_enrolment",
	{
		organizationId: orgId(),
		studentId: text("student_id").notNull(),
		deviceId: text("device_id").notNull(),
		modelId: text("model_id").notNull(),
		enrolledAt: tstz("enrolled_at").notNull(),
		removedAt: tstz("removed_at"),
	},
	(t) => [
		primaryKey({ name: "student_enrolment_pk", columns: [t.deviceId, t.studentId] }),
		foreignKey({
			name: "student_enrolment_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "student_enrolment_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}).onDelete("cascade"),
	],
);

export const group = pgTable(
	"class_group",
	{
		id: id(),
		organizationId: orgId(),
		name: text("name").notNull(),
		description: text("description"),
		colour: text("colour", { enum: GROUP_COLOURS }).notNull().default("moss"),
		lateThresholdMinutes: integer("late_threshold_minutes"),
		windowOpensMinutesBefore: integer("window_opens_minutes_before"),
		windowClosesMinutesAfter: integer("window_closes_minutes_after"),
		archivedAt: tstz("archived_at"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		// Also serves lookups by organisation alone.
		unique("class_group_org_id_uq").on(t.organizationId, t.id),
	],
);

export const groupMember = pgTable(
	"group_member",
	{
		id: id(),
		organizationId: orgId(),
		groupId: text("group_id").notNull(),
		studentId: text("student_id").notNull(),
		joinedAt: tstz("joined_at").defaultNow().notNull(),
		leftAt: tstz("left_at"),
	},
	(t) => [
		foreignKey({
			name: "group_member_group_fk",
			columns: [t.organizationId, t.groupId],
			foreignColumns: [group.organizationId, group.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "group_member_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		uniqueIndex("group_member_active_uq").on(t.groupId, t.studentId).where(sql`left_at is null`),
		index("group_member_student_idx").on(t.studentId),
	],
);

export const groupTutor = pgTable(
	"group_tutor",
	{
		organizationId: orgId(),
		groupId: text("group_id").notNull(),
		memberId: text("member_id")
			.notNull()
			.references(() => member.id, { onDelete: "cascade" }),
		createdAt: createdAt(),
	},
	(t) => [
		primaryKey({ name: "group_tutor_pk", columns: [t.groupId, t.memberId] }),
		foreignKey({
			name: "group_tutor_group_fk",
			columns: [t.organizationId, t.groupId],
			foreignColumns: [group.organizationId, group.id],
		}).onDelete("cascade"),
		index("group_tutor_member_idx").on(t.memberId),
	],
);

export const deviceGroup = pgTable(
	"device_group",
	{
		organizationId: orgId(),
		deviceId: text("device_id").notNull(),
		groupId: text("group_id").notNull(),
		createdAt: createdAt(),
	},
	(t) => [
		primaryKey({ name: "device_group_pk", columns: [t.deviceId, t.groupId] }),
		foreignKey({
			name: "device_group_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "device_group_group_fk",
			columns: [t.organizationId, t.groupId],
			foreignColumns: [group.organizationId, group.id],
		}).onDelete("cascade"),
	],
);

export const schedule = pgTable(
	"schedule",
	{
		id: id(),
		organizationId: orgId(),
		groupId: text("group_id").notNull(),
		title: text("title"),
		weekdays: integer("weekdays").array().notNull(),
		startTime: text("start_time").notNull(),
		durationMinutes: integer("duration_minutes").notNull(),
		timezone: text("timezone").notNull(),
		startDate: date("start_date", { mode: "string" }).notNull(),
		endDate: date("end_date", { mode: "string" }),
		deviceId: text("device_id"),
		lateThresholdMinutes: integer("late_threshold_minutes"),
		materialisedUntil: tstz("materialised_until"),
		active: boolean("active").notNull().default(true),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		unique("schedule_org_id_uq").on(t.organizationId, t.id),
		foreignKey({
			name: "schedule_group_fk",
			columns: [t.organizationId, t.groupId],
			foreignColumns: [group.organizationId, group.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "schedule_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}),
	],
);

export const classSession = pgTable(
	"class_session",
	{
		id: id(),
		organizationId: orgId(),
		groupId: text("group_id"),
		scheduleId: text("schedule_id"),
		occurrenceDate: date("occurrence_date", { mode: "string" }),
		title: text("title").notNull(),
		startsAt: tstz("starts_at").notNull(),
		endsAt: tstz("ends_at").notNull(),
		status: text("status", { enum: ["scheduled", "active", "completed", "cancelled"] })
			.notNull()
			.default("scheduled"),
		lateThresholdMinutes: integer("late_threshold_minutes").notNull(),
		windowOpensAt: tstz("window_opens_at").notNull(),
		windowClosesAt: tstz("window_closes_at").notNull(),
		deviceId: text("device_id"),
		notes: text("notes"),
		startedAt: tstz("started_at"),
		endedAt: tstz("ended_at"),
		cancelledAt: tstz("cancelled_at"),
		cancelReason: text("cancel_reason"),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		unique("class_session_org_id_uq").on(t.organizationId, t.id),
		unique("class_session_occurrence_uq").on(t.scheduleId, t.occurrenceDate),
		foreignKey({
			name: "class_session_group_fk",
			columns: [t.organizationId, t.groupId],
			foreignColumns: [group.organizationId, group.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "class_session_schedule_fk",
			columns: [t.organizationId, t.scheduleId],
			foreignColumns: [schedule.organizationId, schedule.id],
		}),
		foreignKey({
			name: "class_session_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}),
		index("class_session_org_starts_idx").on(t.organizationId, t.startsAt),
		index("class_session_group_idx").on(t.groupId, t.startsAt),
	],
);

export const sessionAttendee = pgTable(
	"session_attendee",
	{
		organizationId: orgId(),
		sessionId: text("session_id").notNull(),
		studentId: text("student_id").notNull(),
		source: text("source", { enum: ["group", "manual"] })
			.notNull()
			.default("group"),
		addedAt: createdAt(),
	},
	(t) => [
		primaryKey({ name: "session_attendee_pk", columns: [t.sessionId, t.studentId] }),
		foreignKey({
			name: "session_attendee_session_fk",
			columns: [t.organizationId, t.sessionId],
			foreignColumns: [classSession.organizationId, classSession.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "session_attendee_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		index("session_attendee_student_idx").on(t.studentId),
	],
);

export const attendanceRecord = pgTable(
	"attendance_record",
	{
		id: id(),
		organizationId: orgId(),
		sessionId: text("session_id").notNull(),
		studentId: text("student_id").notNull(),
		status: text("status", { enum: ["present", "late", "absent", "excused"] }).notNull(),
		method: text("method", { enum: ["face", "pin", "manual"] }),
		checkedInAt: tstz("checked_in_at"),
		source: text("source", { enum: ["device", "manual", "system"] }).notNull(),
		manuallyOverridden: boolean("manually_overridden").notNull().default(false),
		deviceId: text("device_id"),
		updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		unique("attendance_record_org_id_uq").on(t.organizationId, t.id),
		unique("attendance_record_session_student_uq").on(t.sessionId, t.studentId),
		foreignKey({
			name: "attendance_record_session_fk",
			columns: [t.organizationId, t.sessionId],
			foreignColumns: [classSession.organizationId, classSession.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "attendance_record_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "attendance_record_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}),
		index("attendance_record_student_idx").on(t.studentId),
	],
);

export const attendanceEvent = pgTable(
	"attendance_event",
	{
		id: id(),
		eventId: uuid("event_id").notNull().unique(),
		organizationId: orgId(),
		deviceId: text("device_id").notNull(),
		sessionId: text("session_id").notNull(),
		studentId: text("student_id").notNull(),
		method: text("method", { enum: ["face", "pin", "manual"] }).notNull(),
		capturedAt: tstz("captured_at").notNull(),
		clockOffsetMs: integer("clock_offset_ms").notNull().default(0),
		correctedAt: tstz("corrected_at").notNull(),
		receivedAt: tstz("received_at").defaultNow().notNull(),
		payloadHash: text("payload_hash").notNull(),
		grantId: text("grant_id"),
		actorMemberId: text("actor_member_id"),
		outcome: text("outcome", {
			enum: ["applied", "ignored_overridden", "rejected", "pending_review", "conflict"],
		}).notNull(),
		status: text("status", { enum: ["present", "late"] }),
		reason: text("reason"),
		recovered: boolean("recovered").notNull().default(false),
		reviewDecision: text("review_decision", { enum: ["accepted", "rejected"] }),
		reviewedBy: text("reviewed_by").references(() => user.id, { onDelete: "set null" }),
		reviewedAt: tstz("reviewed_at"),
		reviewNote: text("review_note"),
	},
	(t) => [
		foreignKey({
			name: "attendance_event_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "attendance_event_session_fk",
			columns: [t.organizationId, t.sessionId],
			foreignColumns: [classSession.organizationId, classSession.id],
		}).onDelete("cascade"),
		foreignKey({
			name: "attendance_event_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		index("attendance_event_org_received_idx").on(t.organizationId, t.receivedAt),
		index("attendance_event_review_idx").on(t.organizationId, t.outcome),
		index("attendance_event_session_student_idx").on(t.sessionId, t.studentId),
	],
);

export const attendanceCorrection = pgTable(
	"attendance_correction",
	{
		id: id(),
		organizationId: orgId(),
		recordId: text("record_id").notNull(),
		fromStatus: text("from_status"),
		toStatus: text("to_status").notNull(),
		reason: text("reason").notNull(),
		actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
	},
	(t) => [
		foreignKey({
			name: "attendance_correction_record_fk",
			columns: [t.organizationId, t.recordId],
			foreignColumns: [attendanceRecord.organizationId, attendanceRecord.id],
		}).onDelete("cascade"),
		index("attendance_correction_record_idx").on(t.recordId),
	],
);

export const devicePairingCode = pgTable("device_pairing_code", {
	id: id(),
	organizationId: orgId(),
	codeHash: text("code_hash").notNull().unique(),
	deviceName: text("device_name"),
	groupIds: text("group_ids").array().notNull().default(sql`'{}'::text[]`),
	createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
	expiresAt: tstz("expires_at").notNull(),
	usedAt: tstz("used_at"),
	deviceId: text("device_id"),
	createdAt: createdAt(),
});

export const deviceRecoveryCode = pgTable(
	"device_recovery_code",
	{
		id: id(),
		organizationId: orgId(),
		deviceId: text("device_id").notNull(),
		codeHash: text("code_hash").notNull().unique(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		expiresAt: tstz("expires_at").notNull(),
		usedAt: tstz("used_at"),
		uploadedCount: integer("uploaded_count"),
		createdAt: createdAt(),
	},
	(t) => [
		foreignKey({
			name: "device_recovery_code_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}).onDelete("cascade"),
	],
);

export const deviceGrant = pgTable(
	"device_grant",
	{
		id: id(),
		organizationId: orgId(),
		deviceId: text("device_id").notNull(),
		issuedAt: tstz("issued_at").defaultNow().notNull(),
		expiresAt: tstz("expires_at").notNull(),
		revokedAt: tstz("revoked_at"),
	},
	(t) => [
		foreignKey({
			name: "device_grant_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}).onDelete("cascade"),
		index("device_grant_device_idx").on(t.deviceId, t.issuedAt),
	],
);

export const auditLog = pgTable(
	"audit_log",
	{
		id: id(),
		organizationId: orgId(),
		actorType: text("actor_type", { enum: ["user", "device", "system"] }).notNull(),
		actorId: text("actor_id"),
		actorName: text("actor_name"),
		action: text("action").notNull(),
		entityType: text("entity_type").notNull(),
		entityId: text("entity_id"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: createdAt(),
	},
	(t) => [
		index("audit_log_org_created_idx").on(t.organizationId, t.createdAt),
		index("audit_log_entity_idx").on(t.entityType, t.entityId),
	],
);

export const notification = pgTable(
	"notification",
	{
		id: id(),
		organizationId: orgId(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		kind: text("kind", { enum: ["review_queue", "device", "member"] }).notNull(),
		title: text("title").notNull(),
		body: text("body"),
		href: text("href"),
		readAt: tstz("read_at"),
		createdAt: createdAt(),
	},
	(t) => [index("notification_user_idx").on(t.userId, t.createdAt)],
);

export const apiRateLimit = pgTable("api_rate_limit", {
	key: text("key").primaryKey(),
	windowStart: tstz("window_start").notNull(),
	count: integer("count").notNull(),
});

export const devMailbox = pgTable("dev_mailbox", {
	id: id(),
	to: text("to").notNull(),
	subject: text("subject").notNull(),
	category: text("category").notNull(),
	text: text("text").notNull(),
	html: text("html").notNull(),
	createdAt: createdAt(),
});

/** People who run the AttendAI service itself. Granted only from the server command line. */
export const platformAdmin = pgTable("platform_admin", {
	userId: text("user_id")
		.primaryKey()
		.references(() => user.id, { onDelete: "cascade" }),
	grantedAt: createdAt(),
	grantedBy: text("granted_by").notNull(),
});

/** Everything a platform administrator does, across organisations. */
export const platformAuditLog = pgTable(
	"platform_audit_log",
	{
		id: id(),
		actorUserId: text("actor_user_id"),
		actorName: text("actor_name"),
		action: text("action").notNull(),
		organizationId: text("organization_id"),
		targetType: text("target_type").notNull(),
		targetId: text("target_id"),
		metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
		createdAt: createdAt(),
	},
	(t) => [index("platform_audit_created_idx").on(t.createdAt)],
);

/** One-off links a student uses to give or withdraw face check-in consent themselves. */
export const consentRequest = pgTable(
	"consent_request",
	{
		id: id(),
		organizationId: orgId(),
		studentId: text("student_id").notNull(),
		tokenHash: text("token_hash").notNull(),
		createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: createdAt(),
		/** Granting is only possible until then. Withdrawing works for as long as the link exists. */
		expiresAt: tstz("expires_at").notNull(),
		respondedAt: tstz("responded_at"),
		replacedAt: tstz("replaced_at"),
	},
	(t) => [
		foreignKey({
			name: "consent_request_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		uniqueIndex("consent_request_token_idx").on(t.tokenHash),
		index("consent_request_student_idx").on(t.studentId),
	],
);

/**
 * A student's face templates, encrypted on the kiosk that enrolled them under a key the server
 * never sees. Kiosks get that key through face_key_wrap, sealed to their own public key.
 */
export const faceTemplateBlob = pgTable(
	"face_template_blob",
	{
		organizationId: orgId(),
		studentId: text("student_id").primaryKey(),
		/** Changes on every re-enrolment, so kiosks know to replace what they hold. */
		version: text("version").notNull(),
		nonce: text("nonce").notNull(),
		ciphertext: text("ciphertext").notNull(),
		sourceDeviceId: text("source_device_id"),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(t) => [
		foreignKey({
			name: "face_template_blob_student_fk",
			columns: [t.organizationId, t.studentId],
			foreignColumns: [student.organizationId, student.id],
		}).onDelete("cascade"),
		index("face_template_blob_org_idx").on(t.organizationId),
	],
);

/** The template key for one student, sealed to one approved kiosk. */
export const faceKeyWrap = pgTable(
	"face_key_wrap",
	{
		organizationId: orgId(),
		studentId: text("student_id")
			.notNull()
			.references(() => faceTemplateBlob.studentId, { onDelete: "cascade" }),
		deviceId: text("device_id").notNull(),
		blobVersion: text("blob_version").notNull(),
		ephemeral: text("ephemeral").notNull(),
		sealed: text("sealed").notNull(),
		createdAt: createdAt(),
	},
	(t) => [
		primaryKey({ name: "face_key_wrap_pk", columns: [t.studentId, t.deviceId] }),
		foreignKey({
			name: "face_key_wrap_device_fk",
			columns: [t.organizationId, t.deviceId],
			foreignColumns: [device.organizationId, device.id],
		}).onDelete("cascade"),
		index("face_key_wrap_device_idx").on(t.deviceId),
	],
);

/**
 * The organisation's own outgoing mail server. Invitations, consent links and notifications for
 * the organisation are sent through it when it's switched on. The password is encrypted with a
 * key derived from the server secret and never sent back to the browser.
 */
export const organizationMailSettings = pgTable("organization_mail_settings", {
	organizationId: text("organization_id")
		.primaryKey()
		.references(() => organization.id, { onDelete: "cascade" }),
	enabled: boolean("enabled").notNull().default(false),
	host: text("host").notNull(),
	port: integer("port").notNull().default(587),
	security: text("security", { enum: ["starttls", "tls", "none"] })
		.notNull()
		.default("starttls"),
	username: text("username"),
	passwordNonce: text("password_nonce"),
	passwordCiphertext: text("password_ciphertext"),
	fromName: text("from_name"),
	fromAddress: text("from_address").notNull(),
	replyTo: text("reply_to"),
	lastTestAt: tstz("last_test_at"),
	lastTestError: text("last_test_error"),
	updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
	updatedAt: updatedAt(),
});
