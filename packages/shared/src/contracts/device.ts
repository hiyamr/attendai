import { z } from "zod";

import { CHECK_IN_METHODS, EVENT_OUTCOMES } from "../attendance";

export const pairRequestSchema = z.object({
	code: z.string().trim().min(6).max(16),
	name: z.string().trim().min(1).max(80),
	platform: z.string().trim().min(1).max(40),
	softwareVersion: z.string().trim().min(1).max(40),
	models: z.record(z.string(), z.string().max(80)).default({}),
});
export type PairRequest = z.infer<typeof pairRequestSchema>;

export const deviceEventSchema = z.object({
	eventId: z.uuid(),
	sessionId: z.string().min(1).max(64),
	studentId: z.string().min(1).max(64),
	method: z.enum(CHECK_IN_METHODS),
	capturedAt: z.iso.datetime({ offset: true }),
	clockOffsetMs: z
		.number()
		.int()
		.min(-7 * 24 * 3600_000)
		.max(7 * 24 * 3600_000),
	grantId: z.string().min(1).max(64),
	actorMemberId: z.string().min(1).max(64).nullable().default(null),
});
export type DeviceEvent = z.infer<typeof deviceEventSchema>;

export const eventBatchSchema = z.object({
	events: z.array(deviceEventSchema).min(1).max(200),
});

export const eventResultSchema = z.object({
	eventId: z.string(),
	outcome: z.enum(EVENT_OUTCOMES),
	status: z.enum(["present", "late"]).nullable(),
	reason: z.string().nullable(),
});
export type EventResult = z.infer<typeof eventResultSchema>;

export const CAMERA_STATUSES = ["ready", "in_use", "unavailable", "not_configured"] as const;

/** A raw 32-byte X25519 public key or ephemeral key, base64 encoded. */
const x25519Key = z.string().regex(/^[A-Za-z0-9+/]{43}=$/, "Expected a base64 X25519 key");
const base64 = (max: number) =>
	z
		.string()
		.min(4)
		.max(max)
		.regex(/^[A-Za-z0-9+/]+={0,2}$/, "Expected base64");
const id = z.string().min(1).max(64);
const sealedKey = z.object({ deviceId: id, ephemeral: x25519Key, sealed: base64(200) });

export const heartbeatSchema = z.object({
	softwareVersion: z.string().max(40),
	platform: z.string().max(40),
	models: z.record(z.string(), z.string().max(80)).default({}),
	pendingCount: z.number().int().min(0),
	quarantinedCount: z.number().int().min(0).default(0),
	camera: z.object({
		status: z.enum(CAMERA_STATUSES),
		name: z.string().max(120).nullable(),
	}),
	clockTrusted: z.boolean(),
	/** Public key for receiving shared face templates. The private key stays on the kiosk. */
	sharingPublicKey: x25519Key.nullable().default(null),
	audit: z
		.array(
			z.object({
				id: z.string().max(64),
				action: z.string().max(64),
				actorMemberId: z.string().max(64).nullable(),
				at: z.iso.datetime({ offset: true }),
				detail: z.record(z.string(), z.unknown()).default({}),
			}),
		)
		.max(500)
		.default([]),
});
export type Heartbeat = z.infer<typeof heartbeatSchema>;

/**
 * A student's templates encrypted on the kiosk under a fresh key, with that key sealed to each
 * approved kiosk. The server stores both as they are and holds no key for either. That protects
 * against a leak of the server's data, not a compromised server, which could list its own key.
 */
export const faceTemplateUploadSchema = z.object({
	studentId: id,
	version: z.uuid(),
	nonce: base64(32),
	ciphertext: base64(200_000),
	wraps: z.array(sealedKey).min(1).max(500),
});
export type FaceTemplateUpload = z.infer<typeof faceTemplateUploadSchema>;

/** Keys sealed for kiosks approved after the student was enrolled. */
export const faceWrapsSchema = z.object({
	wraps: z
		.array(sealedKey.extend({ studentId: id, version: z.uuid() }))
		.min(1)
		.max(500),
});

export const faceTemplateDeleteSchema = z.object({ studentId: id });

export const recoverySchema = z.object({
	deviceId: z.string().min(1).max(64),
	recoveryCode: z.string().trim().min(6).max(32),
	events: z.array(deviceEventSchema).max(5000),
});

export type RosterSession = {
	id: string;
	title: string;
	groupName: string | null;
	startsAt: string;
	endsAt: string;
	windowOpensAt: string;
	windowClosesAt: string;
	lateAfter: string;
	status: "scheduled" | "active";
	expectedStudentIds: string[];
};

export type RosterStudent = {
	id: string;
	code: string;
	displayName: string;
	fullName: string;
	biometricConsent: boolean;
	consentChangedAt: string | null;
	pin: { verifier: string; version: number } | null;
	/** Their consent covers sharing, so this kiosk may share their templates when it enrols them. */
	shareFace: boolean;
};

/** Encrypted face templates for this kiosk's students, each with the key sealed to this kiosk. */
export type RosterFaceTemplate = {
	studentId: string;
	version: string;
	nonce: string;
	ciphertext: string;
	ephemeral: string;
	sealed: string;
};

export type RosterFaceSharing = {
	/** The organisation shares templates and has approved this kiosk. */
	enabled: boolean;
	/** Approved kiosks to seal each new template key to, this one included. */
	recipients: { deviceId: string; publicKey: string }[];
	templates: RosterFaceTemplate[];
	/** Kiosks approved later that still need a key this kiosk holds. */
	wrapRequests: { studentId: string; version: string; deviceId: string; publicKey: string }[];
};

export type RosterStaff = {
	memberId: string;
	name: string;
	role: "owner" | "admin" | "tutor";
	pinVerifier: string | null;
	/** Kiosk ID the member types with their passphrase. */
	staffCode: string | null;
};

/** How the kiosk looks. The CSS has already been checked against the allowlist on the server. */
export type RosterBranding = {
	colour: string | null;
	logo: string | null;
	welcome: string | null;
	css: string | null;
	appName: string | null;
	accent: string | null;
	sidebar: string | null;
	background: string | null;
	headingFont: string | null;
	bodyFont: string | null;
	radius: string | null;
	logoDark: string | null;
};

export type RosterPayload = {
	typ: "attendai.roster";
	deviceId: string;
	/** Current device name, so renames in the dashboard reach the kiosk. */
	deviceName: string;
	organizationId: string;
	organizationName: string;
	rosterVersion: string;
	issuedAt: string;
	serverTime: string;
	timezone: string;
	grant: { id: string; issuedAt: string; expiresAt: string };
	settings: {
		faceEnabled: boolean;
		pinEnabled: boolean;
		manualEnabled: boolean;
		livenessEnabled: boolean;
		faceThreshold: number | null;
		branding: RosterBranding;
	};
	sessions: RosterSession[];
	students: RosterStudent[];
	staff: RosterStaff[];
	revokedGrantIds: string[];
	/** Students enrolled on this kiosk who are now archived or without consent: it deletes their face data. */
	removedStudentIds: string[];
	faceSharing: RosterFaceSharing;
};

export type ElevationPayload = {
	typ: "attendai.elevation";
	deviceId: string;
	organizationId: string;
	memberId: string;
	memberName: string;
	role: "owner" | "admin" | "tutor";
	scopes: string[];
	nonce: string;
	issuedAt: string;
	expiresAt: string;
};

export type GrantPayload = {
	typ: "attendai.grant";
	deviceId: string;
	grantId: string;
	issuedAt: string;
	expiresAt: string;
};
