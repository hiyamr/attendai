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
