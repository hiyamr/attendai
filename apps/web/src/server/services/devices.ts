import {
	attendanceEvent,
	auditLog,
	classSession,
	device,
	deviceGrant,
	deviceGroup,
	devicePairingCode,
	deviceRecoveryCode,
	faceKeyWrap,
	group,
	groupTutor,
	member,
	memberKioskPin,
	memberStaffId,
	organization,
	organizationSettings,
	sessionAttendee,
	student,
	studentEnrolment,
	studentPin,
	user,
} from "@attendai/db/schema";
import { displayName, lateAfter } from "@attendai/shared/attendance";
import type {
	DeviceEvent,
	ElevationPayload,
	EventResult,
	GrantPayload,
	Heartbeat,
	PairRequest,
	RosterPayload,
} from "@attendai/shared/contracts/device";
import { ELEVATION_PERMISSION, type ElevationScope, isRole } from "@attendai/shared/permissions";
import { validateKioskPassphrase } from "@attendai/shared/pin";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";

import { ENV } from "@/env.server";
import { db } from "@/services";

import { audit, auditDevice } from "../audit";
import { assertCan, type MemberContext } from "../context";
import {
	canonicalJson,
	hashSecret,
	loadSigningKey,
	normaliseCode,
	randomCode,
	randomToken,
	sha256,
	signJws,
} from "../crypto";
import { AppError, badRequest, conflict, forbidden, notFound } from "../http";
import { accessibleGroupIds } from "../scope";
import { applyEvent } from "./attendance";
import { themeFromSettings } from "./branding";
import { keyFingerprint, recordSharingKey, rosterFaceSharing, sharingActive } from "./face-sharing";
import { notifyAdmins } from "./notifications";
import { getSettings } from "./organisation";
import { ensureMaterialised } from "./sessions";
import { ensureStaffIds, staffIdFor } from "./staff-ids";

const PAIRING_TTL_MS = 10 * 60_000;
const RECOVERY_TTL_MS = 30 * 60_000;
const ELEVATION_TTL_MS = 5 * 60_000;

export type AuthenticatedDevice = typeof device.$inferSelect;

function signingKey() {
	return loadSigningKey(ENV.DEVICE_SIGNING_KEY);
}

function signingKeys() {
	const key = signingKey();
	return [{ kid: key.kid, publicKey: key.publicKeyRaw }];
}

// ---------- Pairing ----------

export const pairingCodeSchema = z.object({
	deviceName: z.string().trim().max(80).optional(),
	groupIds: z.array(z.string()).max(200).default([]),
});

async function assertOwnGroups(organizationId: string, groupIds: string[]) {
	if (!groupIds.length) return;
	const rows = await db
		.select({ id: group.id })
		.from(group)
		.where(and(eq(group.organizationId, organizationId), inArray(group.id, groupIds)));
	if (rows.length !== new Set(groupIds).size) throw badRequest("Some groups could not be found.");
}

export async function createPairingCode(ctx: MemberContext, input: z.infer<typeof pairingCodeSchema>) {
	assertCan(ctx, "devices.manage");
	await assertOwnGroups(ctx.organizationId, input.groupIds);
	const code = randomCode(2, 4);
	const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
	await db.transaction(async (tx) => {
		await tx.insert(devicePairingCode).values({
			organizationId: ctx.organizationId,
			codeHash: sha256(normaliseCode(code)),
			deviceName: input.deviceName || null,
			groupIds: [...new Set(input.groupIds)],
			createdBy: ctx.userId,
			expiresAt,
		});
		await audit(tx, ctx, {
			action: "device.pairing_code_created",
			entityType: "device",
			metadata: { groups: input.groupIds.length },
		});
	});
	return { code, expiresAt };
}

export async function pairDevice(input: PairRequest) {
	const codeHash = sha256(normaliseCode(input.code));
	const result = await db.transaction(async (tx) => {
		const [code] = await tx
			.select()
			.from(devicePairingCode)
			.where(
				and(
					eq(devicePairingCode.codeHash, codeHash),
					isNull(devicePairingCode.usedAt),
					gt(devicePairingCode.expiresAt, new Date()),
				),
			)
			.for("update");
		if (!code) throw new AppError("invalid_code", "That pairing code is not valid or has expired.");

		const deviceId = crypto.randomUUID();
		const credential = `adc_${deviceId}_${randomToken(32)}`;
		const [created] = await tx
			.insert(device)
			.values({
				id: deviceId,
				organizationId: code.organizationId,
				name: code.deviceName || input.name,
				credentialHash: sha256(credential),
				platform: input.platform,
				softwareVersion: input.softwareVersion,
				models: input.models,
				pairedBy: code.createdBy,
				lastSeenAt: new Date(),
			})
			.returning();
		if (!created) throw new Error("Device was not created");
		await tx
			.update(devicePairingCode)
			.set({ usedAt: new Date(), deviceId })
			.where(eq(devicePairingCode.id, code.id));

		let groupIds = code.groupIds;
		if (groupIds.length === 0) {
			groupIds = (
				await tx
					.select({ id: group.id })
					.from(group)
					.where(and(eq(group.organizationId, code.organizationId), isNull(group.archivedAt)))
			).map((g) => g.id);
		}
		if (groupIds.length) {
			await tx
				.insert(deviceGroup)
				.values(groupIds.map((groupId) => ({ organizationId: code.organizationId, deviceId, groupId })))
				.onConflictDoNothing();
		}
		const [org] = await tx
			.select({ name: organization.name })
			.from(organization)
			.where(eq(organization.id, code.organizationId));
		await auditDevice(tx, code.organizationId, created, {
			action: "device.paired",
			entityType: "device",
			entityId: deviceId,
			metadata: { platform: input.platform, softwareVersion: input.softwareVersion },
		});
		return {
			created,
			response: {
				deviceId,
				organizationId: code.organizationId,
				organizationName: org?.name ?? "",
				credential,
				signingKeys: signingKeys(),
				serverTime: new Date().toISOString(),
			},
		};
	});
	await notifyAdmins(result.created.organizationId, {
		kind: "device",
		title: `${result.created.name} was paired`,
		body: "A new device can now take check-ins for your organisation.",
		href: "/app/devices",
	}).catch(() => undefined);
	return result;
}

export async function authenticateDevice(request: Request): Promise<AuthenticatedDevice> {
	const header = request.headers.get("authorization") ?? "";
	const match = /^Bearer (adc_[0-9a-f-]{36}_[A-Za-z0-9_-]{20,})$/.exec(header);
	if (!match?.[1]) throw new AppError("unauthorized", "Device credential missing or malformed.");
	const [row] = await db
		.select()
		.from(device)
		.where(eq(device.credentialHash, sha256(match[1])));
	if (!row) throw new AppError("unauthorized", "Device credential not recognised.");
	if (row.status === "revoked") throw new AppError("device_revoked", "This device has been revoked.");
	const [org] = await db
		.select({ suspendedAt: organizationSettings.suspendedAt })
		.from(organizationSettings)
		.where(eq(organizationSettings.organizationId, row.organizationId));
	if (org?.suspendedAt) {
		// Check-ins already taken stay queued on the device and sync once the organisation is restored.
		throw new AppError("organisation_suspended", "This organisation is suspended.");
	}
	return row;
}

// ---------- Roster and grants ----------

type Grant = typeof deviceGrant.$inferSelect;

async function issueGrant(target: AuthenticatedDevice, hours: number): Promise<Grant> {
	const [latest] = await db
		.select()
		.from(deviceGrant)
		.where(and(eq(deviceGrant.deviceId, target.id), isNull(deviceGrant.revokedAt)))
		.orderBy(desc(deviceGrant.issuedAt))
		.limit(1);
	const windowMs = hours * 3600_000;
	if (latest && latest.expiresAt.getTime() - Date.now() > windowMs / 2) return latest;
	const [created] = await db
		.insert(deviceGrant)
		.values({
			organizationId: target.organizationId,
			deviceId: target.id,
			expiresAt: new Date(Date.now() + windowMs),
		})
		.returning();
	if (!created) throw new Error("Grant was not issued");
	return created;
}

function grantHours(target: AuthenticatedDevice, settings: { offlineGrantHours: number }) {
	return Math.min(target.offlineGrantHours ?? settings.offlineGrantHours, 14 * 24);
}

export async function deviceGroupIds(deviceId: string, organizationId: string) {
	const rows = await db
		.select({ groupId: deviceGroup.groupId })
		.from(deviceGroup)
		.where(and(eq(deviceGroup.organizationId, organizationId), eq(deviceGroup.deviceId, deviceId)));
	return rows.map((r) => r.groupId);
}

function sessionScope(deviceId: string, groupIds: string[]) {
	return or(
		eq(classSession.deviceId, deviceId),
		groupIds.length ? inArray(classSession.groupId, groupIds) : sql`false`,
	);
}

/**
 * The signed roster for a device. With `versionOnly` (heartbeats and conditional requests) it
 * skips the face template ciphertext, the signature and the sync timestamp: only the version is
 * needed, and the version never depends on the ciphertext.
 */
export async function buildRoster(
	target: AuthenticatedDevice,
	options: { versionOnly: true },
): Promise<{ jws: null; version: string; grant: Grant }>;
export async function buildRoster(
	target: AuthenticatedDevice,
	options?: { versionOnly?: false },
): Promise<{ jws: string; version: string; grant: Grant }>;
export async function buildRoster(
	target: AuthenticatedDevice,
	options: { versionOnly?: boolean } = {},
): Promise<{ jws: string | null; version: string; grant: Grant }> {
	await ensureMaterialised(target.organizationId);
	const [settings, groupIds] = await Promise.all([
		getSettings(target.organizationId),
		deviceGroupIds(target.id, target.organizationId),
	]);
	const grant = await issueGrant(target, grantHours(target, settings));
	const now = new Date();

	const sessions = await db
		.select({
			id: classSession.id,
			title: classSession.title,
			groupName: group.name,
			startsAt: classSession.startsAt,
			endsAt: classSession.endsAt,
			windowOpensAt: classSession.windowOpensAt,
			windowClosesAt: classSession.windowClosesAt,
			lateThresholdMinutes: classSession.lateThresholdMinutes,
			status: classSession.status,
		})
		.from(classSession)
		.leftJoin(group, eq(group.id, classSession.groupId))
		.where(
			and(
				eq(classSession.organizationId, target.organizationId),
				inArray(classSession.status, ["scheduled", "active"]),
				gte(classSession.windowClosesAt, new Date(now.getTime() - 86_400_000)),
				lte(classSession.windowOpensAt, grant.expiresAt),
				sessionScope(target.id, groupIds),
			),
		)
		.orderBy(asc(classSession.startsAt))
		.limit(500);
	const sessionIds = sessions.map((s) => s.id);
	const attendees = sessionIds.length
		? await db
				.select({ sessionId: sessionAttendee.sessionId, studentId: sessionAttendee.studentId })
				.from(sessionAttendee)
				.innerJoin(student, eq(student.id, sessionAttendee.studentId))
				.where(
					and(
						eq(sessionAttendee.organizationId, target.organizationId),
						inArray(sessionAttendee.sessionId, sessionIds),
						isNull(student.archivedAt),
					),
				)
		: [];
	const studentIds = [...new Set(attendees.map((a) => a.studentId))];
	const attendeesBySession = new Map<string, string[]>();
	for (const a of attendees) {
		const list = attendeesBySession.get(a.sessionId);
		if (list) list.push(a.studentId);
		else attendeesBySession.set(a.sessionId, [a.studentId]);
	}
	await ensureStaffIds(target.organizationId);
	const [removed, students, staffRows, tutorGroups, revoked, [org]] = await Promise.all([
		// Students enrolled on this kiosk who are now archived or without consent: it deletes their faces.
		db
			.select({ id: studentEnrolment.studentId })
			.from(studentEnrolment)
			.innerJoin(student, eq(student.id, studentEnrolment.studentId))
			.where(
				and(
					eq(studentEnrolment.deviceId, target.id),
					isNull(studentEnrolment.removedAt),
					or(sql`${student.archivedAt} is not null`, eq(student.biometricConsent, false)),
				),
			)
			.orderBy(asc(studentEnrolment.studentId)),
		studentIds.length
			? db
					.select({
						id: student.id,
						code: student.code,
						givenName: student.givenName,
						familyName: student.familyName,
						biometricConsent: student.biometricConsent,
						consentCoversSharing: student.consentCoversSharing,
						consentUpdatedAt: student.consentUpdatedAt,
						verifier: studentPin.offlineVerifier,
						pinVersion: studentPin.version,
					})
					.from(student)
					.leftJoin(studentPin, eq(studentPin.studentId, student.id))
					.where(and(eq(student.organizationId, target.organizationId), inArray(student.id, studentIds)))
					.orderBy(asc(student.id))
			: [],
		db
			.select({
				memberId: member.id,
				name: user.name,
				role: member.role,
				pinVerifier: memberKioskPin.offlineVerifier,
				staffCode: memberStaffId.staffId,
			})
			.from(member)
			.innerJoin(user, eq(user.id, member.userId))
			.leftJoin(memberKioskPin, eq(memberKioskPin.memberId, member.id))
			.leftJoin(memberStaffId, eq(memberStaffId.memberId, member.id))
			.where(eq(member.organizationId, target.organizationId))
			.orderBy(asc(member.id)),
		db
			.select({ memberId: groupTutor.memberId, groupId: groupTutor.groupId })
			.from(groupTutor)
			.where(eq(groupTutor.organizationId, target.organizationId)),
		db
			.select({ id: deviceGrant.id })
			.from(deviceGrant)
			.where(and(eq(deviceGrant.deviceId, target.id), sql`${deviceGrant.revokedAt} is not null`)),
		db
			.select({ name: organization.name })
			.from(organization)
			.where(eq(organization.id, target.organizationId)),
	]);
	const staff = staffRows
		.filter((s) => isRole(s.role))
		.filter(
			(s) =>
				s.role !== "tutor" ||
				tutorGroups.some((t) => t.memberId === s.memberId && groupIds.includes(t.groupId)),
		)
		.map((s) => ({
			memberId: s.memberId,
			name: s.name,
			role: s.role as "owner" | "admin" | "tutor",
			pinVerifier: s.pinVerifier ?? null,
			staffCode: s.staffCode ?? null,
		}));

	const content = {
		deviceId: target.id,
		deviceName: target.name,
		organizationId: target.organizationId,
		organizationName: org?.name ?? "",
		timezone: settings.timezone,
		settings: {
			faceEnabled: settings.checkInFace && settings.biometricEnabled,
			pinEnabled: settings.checkInPin,
			manualEnabled: settings.checkInManual,
			livenessEnabled: settings.livenessEnabled,
			faceThreshold: settings.faceThreshold,
			branding: rosterBranding(themeFromSettings(settings)),
		},
		sessions: sessions.map((s) => ({
			id: s.id,
			title: s.title,
			groupName: s.groupName,
			startsAt: s.startsAt.toISOString(),
			endsAt: s.endsAt.toISOString(),
			windowOpensAt: s.windowOpensAt.toISOString(),
			windowClosesAt: s.windowClosesAt.toISOString(),
			lateAfter: lateAfter(s.startsAt, s.lateThresholdMinutes).toISOString(),
			status: s.status as "scheduled" | "active",
			expectedStudentIds: [...(attendeesBySession.get(s.id) ?? [])].sort(),
		})),
		students: students.map((s) => ({
			id: s.id,
			code: s.code,
			displayName: displayName(s.givenName, s.familyName),
			fullName: `${s.givenName} ${s.familyName}`.trim(),
			biometricConsent: s.biometricConsent && settings.biometricEnabled,
			consentChangedAt: s.consentUpdatedAt?.toISOString() ?? null,
			pin: s.verifier && settings.checkInPin ? { verifier: s.verifier, version: s.pinVersion ?? 1 } : null,
			shareFace:
				s.biometricConsent && s.consentCoversSharing && settings.biometricEnabled && sharingActive(settings),
		})),
		staff,
		revokedGrantIds: revoked.map((r) => r.id),
		removedStudentIds: removed.map((r) => r.id),
		faceSharing: await rosterFaceSharing(target, settings, studentIds, {
			withCiphertext: !options.versionOnly,
		}),
	};
	// A new upload always gets a new template version, so the version can ignore the ciphertext.
	const version = sha256(
		canonicalJson({
			...content,
			faceSharing: {
				...content.faceSharing,
				templates: content.faceSharing.templates.map(({ ciphertext: _c, nonce: _n, ...rest }) => rest),
			},
		}),
	);
	if (options.versionOnly) return { jws: null, version, grant };
	const payload: RosterPayload = {
		typ: "attendai.roster",
		...content,
		rosterVersion: version,
		issuedAt: now.toISOString(),
		serverTime: now.toISOString(),
		grant: { id: grant.id, issuedAt: grant.issuedAt.toISOString(), expiresAt: grant.expiresAt.toISOString() },
	};
	await db.update(device).set({ lastSyncAt: now, lastSeenAt: now }).where(eq(device.id, target.id));
	return { jws: signJws(signingKey(), "attendai.roster+jws", payload), version, grant };
}

// ---------- Events ----------

function eventHash(event: DeviceEvent): string {
	return sha256(
		canonicalJson({
			eventId: event.eventId,
			sessionId: event.sessionId,
			studentId: event.studentId,
			method: event.method,
			capturedAt: new Date(event.capturedAt).toISOString(),
			clockOffsetMs: event.clockOffsetMs,
			grantId: event.grantId,
			actorMemberId: event.actorMemberId ?? null,
		}),
	);
}

function eventValues(event: DeviceEvent, organizationId: string, deviceId: string) {
	const capturedAt = new Date(event.capturedAt);
	return {
		eventId: event.eventId,
		organizationId,
		deviceId,
		sessionId: event.sessionId,
		studentId: event.studentId,
		method: event.method,
		capturedAt,
		clockOffsetMs: event.clockOffsetMs,
		correctedAt: new Date(capturedAt.getTime() + event.clockOffsetMs),
		payloadHash: eventHash(event),
		grantId: event.grantId,
		actorMemberId: event.actorMemberId,
	};
}

/** The ids, among those given, of this organisation's sessions (optionally in a scope) and students. */
async function knownIds(organizationId: string, events: DeviceEvent[], sessionWhere?: SQL) {
	const sessionIds = [...new Set(events.map((e) => e.sessionId))];
	const studentIds = [...new Set(events.map((e) => e.studentId))];
	if (!events.length) return { sessions: new Set<string>(), students: new Set<string>() };
	const [sessions, students] = await Promise.all([
		db
			.select({ id: classSession.id })
			.from(classSession)
			.where(
				and(
					eq(classSession.organizationId, organizationId),
					inArray(classSession.id, sessionIds),
					sessionWhere,
				),
			),
		db
			.select({ id: student.id })
			.from(student)
			.where(and(eq(student.organizationId, organizationId), inArray(student.id, studentIds))),
	]);
	return { sessions: new Set(sessions.map((r) => r.id)), students: new Set(students.map((r) => r.id)) };
}

export async function ingestEvents(
	target: AuthenticatedDevice,
	events: DeviceEvent[],
): Promise<EventResult[]> {
	const groupIds = await deviceGroupIds(target.id, target.organizationId);
	const results: EventResult[] = [];
	let needsReview = 0;
	const eventIds = [...new Set(events.map((e) => e.eventId))];
	const [stored, known] = await Promise.all([
		eventIds.length
			? db
					.select({
						eventId: attendanceEvent.eventId,
						organizationId: attendanceEvent.organizationId,
						payloadHash: attendanceEvent.payloadHash,
						outcome: attendanceEvent.outcome,
						status: attendanceEvent.status,
						reason: attendanceEvent.reason,
					})
					.from(attendanceEvent)
					.where(inArray(attendanceEvent.eventId, eventIds))
			: [],
		knownIds(target.organizationId, events, sessionScope(target.id, groupIds)),
	]);
	// Updated as the batch is processed, so a repeated event id within one batch behaves as a later retry.
	const seen = new Map(stored.map((row) => [row.eventId, row]));

	for (const event of events) {
		const payloadHash = eventHash(event);
		const existing = seen.get(event.eventId);
		if (existing) {
			if (existing.organizationId === target.organizationId && existing.payloadHash === payloadHash) {
				results.push({
					eventId: event.eventId,
					outcome: existing.outcome,
					status: existing.status,
					reason: existing.reason,
				});
			} else {
				needsReview += 1;
				await auditDevice(db, target.organizationId, target, {
					action: "attendance_event.conflict",
					entityType: "attendance_event",
					entityId: event.eventId,
					metadata: { reason: "event_id_reused_with_different_payload" },
				});
				results.push({
					eventId: event.eventId,
					outcome: "conflict",
					status: null,
					reason: "event_id_reused",
				});
			}
			continue;
		}

		if (!known.sessions.has(event.sessionId)) {
			results.push({
				eventId: event.eventId,
				outcome: "rejected",
				status: null,
				reason: "session_not_assigned",
			});
			continue;
		}
		if (!known.students.has(event.studentId)) {
			results.push({ eventId: event.eventId, outcome: "rejected", status: null, reason: "unknown_student" });
			continue;
		}

		const receivedAt = new Date();
		const values = eventValues(event, target.organizationId, target.id);
		const result = await db.transaction(async (tx) => {
			const inserted = await tx
				.insert(attendanceEvent)
				.values({ ...values, receivedAt, outcome: "rejected" })
				.onConflictDoNothing({ target: attendanceEvent.eventId })
				.returning({ id: attendanceEvent.id });
			if (!inserted[0]) return null;
			const decision = await applyEvent(tx, {
				organizationId: target.organizationId,
				sessionId: event.sessionId,
				studentId: event.studentId,
				method: event.method,
				capturedAt: values.capturedAt,
				clockOffsetMs: event.clockOffsetMs,
				receivedAt,
				deviceId: target.id,
			});
			const status = decision.outcome === "applied" ? decision.status : null;
			const reason = "reason" in decision ? decision.reason : null;
			await tx
				.update(attendanceEvent)
				.set({ outcome: decision.outcome, status, reason })
				.where(eq(attendanceEvent.id, inserted[0].id));
			return { eventId: event.eventId, outcome: decision.outcome, status, reason } satisfies EventResult;
		});

		if (!result) {
			const [row] = await db
				.select({
					outcome: attendanceEvent.outcome,
					status: attendanceEvent.status,
					reason: attendanceEvent.reason,
				})
				.from(attendanceEvent)
				.where(eq(attendanceEvent.eventId, event.eventId));
			results.push({
				eventId: event.eventId,
				outcome: row?.outcome ?? "conflict",
				status: row?.status ?? null,
				reason: row?.reason ?? "concurrent_duplicate",
			});
			continue;
		}
		seen.set(event.eventId, { ...result, organizationId: target.organizationId, payloadHash });
		if (result.outcome === "pending_review") needsReview += 1;
		results.push(result);
	}

	await db
		.update(device)
		.set({ lastSyncAt: new Date(), lastSeenAt: new Date() })
		.where(eq(device.id, target.id));
	if (needsReview > 0) {
		await notifyAdmins(target.organizationId, {
			kind: "review_queue",
			title: `${needsReview} check-in${needsReview === 1 ? "" : "s"} from ${target.name} need review`,
			body: "Some check-ins could not be applied automatically.",
			href: "/app/attendance/review",
		});
	}
	return results;
}

// ---------- Heartbeat ----------

export async function heartbeat(target: AuthenticatedDevice, input: Heartbeat) {
	const now = new Date();
	await db
		.update(device)
		.set({
			lastSeenAt: now,
			softwareVersion: input.softwareVersion,
			platform: input.platform,
			models: input.models,
			pendingCount: input.pendingCount,
			quarantinedCount: input.quarantinedCount,
			cameraStatus: input.camera.status,
			cameraName: input.camera.name,
			clockTrusted: input.clockTrusted,
		})
		.where(eq(device.id, target.id));

	const localId = sql<string>`${auditLog.metadata}->>'localId'`;
	const entryStudent = (entry: (typeof input.audit)[number]) =>
		typeof entry.detail.studentId === "string" ? entry.detail.studentId : null;
	const studentIds = [...new Set(input.audit.map(entryStudent).filter((id) => id !== null))];
	const [seenRows, ownedRows] = input.audit.length
		? await Promise.all([
				db
					.select({ localId })
					.from(auditLog)
					.where(
						and(
							eq(auditLog.organizationId, target.organizationId),
							eq(auditLog.actorId, target.id),
							inArray(
								localId,
								input.audit.map((entry) => entry.id),
							),
						),
					),
				studentIds.length
					? db
							.select({ id: student.id })
							.from(student)
							.where(and(eq(student.organizationId, target.organizationId), inArray(student.id, studentIds)))
					: [],
			])
		: [[], []];
	const seen = new Set(seenRows.map((row) => row.localId));
	const owned = new Set(ownedRows.map((row) => row.id));

	for (const entry of input.audit) {
		if (seen.has(entry.id)) continue;
		seen.add(entry.id);
		const studentId = entryStudent(entry);
		// Kiosks report these as template_enrolled and template_deleted.
		const enrolled = entry.action === "enrolment.created" || entry.action === "template_enrolled";
		const removed = entry.action === "enrolment.deleted" || entry.action === "template_deleted";
		if (studentId && (enrolled || removed)) {
			if (owned.has(studentId)) {
				if (enrolled) {
					await db
						.insert(studentEnrolment)
						.values({
							organizationId: target.organizationId,
							studentId,
							deviceId: target.id,
							modelId: String(entry.detail.modelId ?? "unknown"),
							enrolledAt: new Date(entry.at),
						})
						.onConflictDoUpdate({
							target: [studentEnrolment.deviceId, studentEnrolment.studentId],
							set: {
								enrolledAt: new Date(entry.at),
								removedAt: null,
								modelId: String(entry.detail.modelId ?? "unknown"),
							},
						});
				} else {
					await db
						.update(studentEnrolment)
						.set({ removedAt: new Date(entry.at) })
						.where(and(eq(studentEnrolment.deviceId, target.id), eq(studentEnrolment.studentId, studentId)));
				}
			}
		}
		await auditDevice(db, target.organizationId, target, {
			action: `device.${entry.action}`.slice(0, 64),
			entityType: studentId ? "student" : "device",
			entityId: studentId ?? target.id,
			metadata: {
				localId: entry.id,
				at: entry.at,
				actorMemberId: entry.actorMemberId,
				...safeDetail(entry.detail),
			},
		});
	}

	const current = await recordSharingKey(target, input.sharingPublicKey);
	const { version, grant } = await buildRoster(current, { versionOnly: true });
	const grantPayload: GrantPayload = {
		typ: "attendai.grant",
		deviceId: target.id,
		grantId: grant.id,
		issuedAt: grant.issuedAt.toISOString(),
		expiresAt: grant.expiresAt.toISOString(),
	};
	return {
		serverTime: now.toISOString(),
		rosterVersion: version,
		grant: signJws(signingKey(), "attendai.grant+jws", grantPayload),
	};
}

function safeDetail(detail: Record<string, unknown>): Record<string, unknown> {
	const allowed = ["studentId", "modelId", "cameraIndex", "pushed", "pulled", "uploaded", "scope", "reason"];
	return Object.fromEntries(
		Object.entries(detail).filter(
			([key, value]) => allowed.includes(key) && ["string", "number", "boolean"].includes(typeof value),
		),
	);
}

// ---------- Management ----------

export async function listDevices(ctx: MemberContext) {
	assertCan(ctx, "devices.read");
	const rows = await db
		.select()
		.from(device)
		.where(eq(device.organizationId, ctx.organizationId))
		.orderBy(asc(device.status), asc(device.name));
	const assignments = rows.length
		? await db
				.select({ deviceId: deviceGroup.deviceId, groupId: group.id, name: group.name })
				.from(deviceGroup)
				.innerJoin(group, eq(group.id, deviceGroup.groupId))
				.where(eq(deviceGroup.organizationId, ctx.organizationId))
		: [];
	return rows.map(({ credentialHash: _hidden, sharingPublicKey, ...row }) => ({
		...row,
		sharingFingerprint: sharingPublicKey ? keyFingerprint(sharingPublicKey) : null,
		online:
			row.status === "active" &&
			row.lastSeenAt !== null &&
			Date.now() - row.lastSeenAt.getTime() < 3 * 60_000,
		groups: assignments.filter((a) => a.deviceId === row.id).map((a) => ({ id: a.groupId, name: a.name })),
	}));
}

async function ownedDevice(ctx: MemberContext, deviceId: string) {
	const [row] = await db
		.select()
		.from(device)
		.where(and(eq(device.organizationId, ctx.organizationId), eq(device.id, deviceId)));
	if (!row) throw notFound("Device");
	return row;
}

export const deviceUpdateSchema = z.object({
	name: z.string().trim().min(1).max(80).optional(),
	groupIds: z.array(z.string()).max(200).optional(),
	offlineGrantHours: z
		.number()
		.int()
		.min(1)
		.max(14 * 24)
		.nullable()
		.optional(),
});

export async function updateDevice(
	ctx: MemberContext,
	deviceId: string,
	input: z.infer<typeof deviceUpdateSchema>,
) {
	assertCan(ctx, "devices.manage");
	const target = await ownedDevice(ctx, deviceId);
	if (target.status === "revoked") throw conflict("Revoked devices cannot be changed.");
	const groupIds = input.groupIds ? [...new Set(input.groupIds)] : undefined;
	if (groupIds) await assertOwnGroups(ctx.organizationId, groupIds);
	await db.transaction(async (tx) => {
		if (input.name !== undefined || input.offlineGrantHours !== undefined) {
			await tx
				.update(device)
				.set({
					...(input.name && { name: input.name }),
					...(input.offlineGrantHours !== undefined && { offlineGrantHours: input.offlineGrantHours }),
				})
				.where(eq(device.id, deviceId));
		}
		if (groupIds) {
			await tx
				.delete(deviceGroup)
				.where(and(eq(deviceGroup.organizationId, ctx.organizationId), eq(deviceGroup.deviceId, deviceId)));
			if (groupIds.length) {
				await tx
					.insert(deviceGroup)
					.values(groupIds.map((groupId) => ({ organizationId: ctx.organizationId, deviceId, groupId })));
			}
		}
		await audit(tx, ctx, {
			action: "device.updated",
			entityType: "device",
			entityId: deviceId,
			metadata: { fields: Object.keys(input) },
		});
	});
}

export async function revokeDevice(ctx: MemberContext, deviceId: string) {
	assertCan(ctx, "devices.manage");
	const target = await ownedDevice(ctx, deviceId);
	if (target.status === "revoked") return;
	const now = new Date();
	await db.transaction(async (tx) => {
		await tx
			.update(device)
			.set({
				status: "revoked",
				revokedAt: now,
				revokedBy: ctx.userId,
				sharingApprovedAt: null,
				sharingApprovedBy: null,
			})
			.where(eq(device.id, deviceId));
		await tx.delete(faceKeyWrap).where(eq(faceKeyWrap.deviceId, deviceId));
		await tx
			.update(deviceGrant)
			.set({ revokedAt: now })
			.where(and(eq(deviceGrant.deviceId, deviceId), isNull(deviceGrant.revokedAt)));
		await audit(tx, ctx, { action: "device.revoked", entityType: "device", entityId: deviceId });
	});
	await notifyAdmins(ctx.organizationId, {
		kind: "device",
		title: `${target.name} was revoked`,
		body: `${ctx.userName} revoked this device. Unsynchronised check-ins on it are kept in quarantine until recovered.`,
		href: "/app/devices",
	});
}

export async function createRecoveryCode(ctx: MemberContext, deviceId: string) {
	assertCan(ctx, "devices.manage");
	const target = await ownedDevice(ctx, deviceId);
	if (target.status !== "revoked") throw conflict("Recovery codes are only needed for revoked devices.");
	const code = randomCode(3, 4);
	const expiresAt = new Date(Date.now() + RECOVERY_TTL_MS);
	await db.transaction(async (tx) => {
		await tx.insert(deviceRecoveryCode).values({
			organizationId: ctx.organizationId,
			deviceId,
			codeHash: sha256(normaliseCode(code)),
			createdBy: ctx.userId,
			expiresAt,
		});
		await audit(tx, ctx, {
			action: "device.recovery_code_created",
			entityType: "device",
			entityId: deviceId,
		});
	});
	return { code, expiresAt };
}

export async function recoverEvents(input: {
	deviceId: string;
	recoveryCode: string;
	events: DeviceEvent[];
}) {
	const codeHash = sha256(normaliseCode(input.recoveryCode));
	const invalid = () => new AppError("invalid_code", "That recovery code is not valid or has expired.");
	const { code, target, accepted } = await db.transaction(async (tx) => {
		// Claiming the code in the same statement that checks it means two uploads can't both use it.
		const [code] = await tx
			.update(deviceRecoveryCode)
			.set({ usedAt: new Date() })
			.where(
				and(
					eq(deviceRecoveryCode.codeHash, codeHash),
					eq(deviceRecoveryCode.deviceId, input.deviceId),
					isNull(deviceRecoveryCode.usedAt),
					gt(deviceRecoveryCode.expiresAt, new Date()),
				),
			)
			.returning();
		if (!code) throw invalid();
		const [target] = await tx
			.select()
			.from(device)
			.where(and(eq(device.id, input.deviceId), eq(device.organizationId, code.organizationId)));
		if (!target) throw invalid();

		const known = await knownIds(code.organizationId, input.events);
		const values = input.events
			.filter((e) => known.sessions.has(e.sessionId) && known.students.has(e.studentId))
			.map((e) => ({
				...eventValues(e, code.organizationId, target.id),
				outcome: "pending_review" as const,
				reason: "recovered_after_revocation",
				recovered: true,
			}));
		const inserted = values.length
			? await tx
					.insert(attendanceEvent)
					.values(values)
					.onConflictDoNothing({ target: attendanceEvent.eventId })
					.returning({ id: attendanceEvent.id })
			: [];
		await tx
			.update(deviceRecoveryCode)
			.set({ uploadedCount: inserted.length })
			.where(eq(deviceRecoveryCode.id, code.id));
		await tx.update(device).set({ quarantinedCount: 0 }).where(eq(device.id, target.id));
		return { code, target, accepted: inserted.length };
	});
	await auditDevice(db, code.organizationId, target, {
		action: "device.quarantine_recovered",
		entityType: "device",
		entityId: target.id,
		metadata: { uploaded: accepted },
	});
	if (accepted > 0) {
		await notifyAdmins(code.organizationId, {
			kind: "review_queue",
			title: `${accepted} recovered check-in${accepted === 1 ? "" : "s"} from ${target.name} need review`,
			body: "Check-ins recorded before the device was revoked were recovered.",
			href: "/app/attendance/review",
		});
	}
	return { accepted };
}

export async function issueElevation(ctx: MemberContext, deviceId: string, scope: ElevationScope) {
	assertCan(ctx, ELEVATION_PERMISSION[scope]);
	const target = await ownedDevice(ctx, deviceId);
	if (target.status !== "active") throw forbidden("This device is not active.");
	// Tutors only get staff tools on kiosks that serve one of their groups.
	const allowed = await accessibleGroupIds(ctx);
	if (allowed && !(await deviceGroupIds(deviceId, ctx.organizationId)).some((id) => allowed.includes(id))) {
		throw forbidden("This kiosk isn't used by any of your groups.");
	}
	const issuedAt = new Date();
	const payload: ElevationPayload = {
		typ: "attendai.elevation",
		deviceId,
		organizationId: ctx.organizationId,
		memberId: ctx.memberId,
		memberName: ctx.userName,
		role: ctx.role,
		scopes: [scope],
		nonce: randomToken(18),
		issuedAt: issuedAt.toISOString(),
		expiresAt: new Date(issuedAt.getTime() + ELEVATION_TTL_MS).toISOString(),
	};
	await audit(db, ctx, {
		action: "device.elevation_issued",
		entityType: "device",
		entityId: deviceId,
		metadata: { scope },
	});
	return signJws(signingKey(), "attendai.elevation+jws", payload);
}

/**
 * Each staff member's own kiosk passphrase. It opens the staff tools on a device for their role,
 * and the device logs who did what. Only a one-way hash reaches devices, inside the signed roster.
 */
export async function setKioskPassphrase(ctx: MemberContext, passphrase: string | null) {
	if (passphrase === null) {
		await db.delete(memberKioskPin).where(eq(memberKioskPin.memberId, ctx.memberId));
		await audit(db, ctx, {
			action: "member.kiosk_passphrase_removed",
			entityType: "member",
			entityId: ctx.memberId,
		});
		return;
	}
	const problem = validateKioskPassphrase(passphrase);
	if (problem) throw badRequest(problem);
	const verifier = await hashSecret(passphrase);
	await db
		.insert(memberKioskPin)
		.values({ memberId: ctx.memberId, organizationId: ctx.organizationId, offlineVerifier: verifier })
		.onConflictDoUpdate({
			target: memberKioskPin.memberId,
			set: { offlineVerifier: verifier, version: sql`${memberKioskPin.version} + 1` },
		});
	await audit(db, ctx, {
		action: "member.kiosk_passphrase_set",
		entityType: "member",
		entityId: ctx.memberId,
	});
	return { staffCode: await staffIdFor(ctx.organizationId, ctx.memberId) };
}

async function kioskAccess(memberId: string) {
	const [row] = await db
		.select({ memberId: memberKioskPin.memberId })
		.from(memberKioskPin)
		.where(eq(memberKioskPin.memberId, memberId));
	return row ?? null;
}

/** Whether the member has a kiosk passphrase, and their staff ID, which they always have. */
export async function getKioskAccess(
	ctx: MemberContext,
): Promise<{ hasPassphrase: boolean; staffCode: string }> {
	const [row, staffCode] = await Promise.all([
		kioskAccess(ctx.memberId),
		staffIdFor(ctx.organizationId, ctx.memberId),
	]);
	return { hasPassphrase: Boolean(row), staffCode };
}

/** The theme as kiosks receive it. The icon stays on the server: kiosks don't need it. */
function rosterBranding(theme: ReturnType<typeof themeFromSettings>) {
	return {
		colour: theme.primary,
		logo: theme.logo,
		welcome: theme.kioskWelcome,
		css: theme.kioskCss,
		appName: theme.appName,
		accent: theme.accent,
		sidebar: theme.sidebar,
		background: theme.background,
		headingFont: theme.headingFont,
		bodyFont: theme.bodyFont,
		radius: theme.radius,
		logoDark: theme.logoDark,
	};
}
