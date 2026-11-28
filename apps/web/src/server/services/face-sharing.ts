import { createHash } from "node:crypto";

import type { Executor } from "@attendai/db";
import { device, faceKeyWrap, faceTemplateBlob, organizationSettings, student } from "@attendai/db/schema";
import type {
	FaceTemplateUpload,
	faceTemplateDeleteSchema,
	faceWrapsSchema,
	RosterFaceSharing,
} from "@attendai/shared/contracts/device";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit, auditDevice } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { badRequest, conflict, notFound } from "../http";
import type { AuthenticatedDevice } from "./devices";
import { getSettings, type OrganisationSettings } from "./organisation";

/**
 * Enrol once, check in at any approved kiosk. Templates are encrypted on the kiosk that enrols
 * the student and the key is sealed to each approved kiosk's own public key, so this server
 * only ever stores and forwards ciphertext. See services/vision security/sealing.py.
 */

const WRAP_REQUEST_LIMIT = 200;

/** Short form of a kiosk's public key, for people to compare with the kiosk's own screen. */
export function keyFingerprint(publicKey: string): string {
	const hex = createHash("sha256")
		.update(Buffer.from(publicKey, "base64"))
		.digest("hex")
		.slice(0, 16)
		.toUpperCase();
	return hex.match(/.{4}/g)?.join(" ") ?? hex;
}

export function sharingActive(settings: OrganisationSettings) {
	return settings.faceSharingEnabled && settings.biometricEnabled;
}

function approved(target: Pick<AuthenticatedDevice, "sharingApprovedAt" | "sharingPublicKey" | "status">) {
	return target.status === "active" && Boolean(target.sharingApprovedAt && target.sharingPublicKey);
}

/** Called on each heartbeat. A new key pair means the old sealed keys are useless and approval starts over. */
/** Stores a new kiosk sharing key and returns the device as it now is. */
export async function recordSharingKey(
	target: AuthenticatedDevice,
	publicKey: string | null,
): Promise<AuthenticatedDevice> {
	if (!publicKey || publicKey === target.sharingPublicKey) return target;
	const replaced = Boolean(target.sharingPublicKey);
	await db.transaction(async (tx) => {
		await tx
			.update(device)
			.set({ sharingPublicKey: publicKey, sharingApprovedAt: null, sharingApprovedBy: null })
			.where(eq(device.id, target.id));
		await tx.delete(faceKeyWrap).where(eq(faceKeyWrap.deviceId, target.id));
		if (replaced) {
			await auditDevice(tx, target.organizationId, target, {
				action: "device.sharing_key_replaced",
				entityType: "device",
				entityId: target.id,
				metadata: { fingerprint: keyFingerprint(publicKey) },
			});
		}
	});
	return { ...target, sharingPublicKey: publicKey, sharingApprovedAt: null, sharingApprovedBy: null };
}

async function approvedDevices(organizationId: string) {
	return db
		.select({ id: device.id, publicKey: device.sharingPublicKey })
		.from(device)
		.where(
			and(
				eq(device.organizationId, organizationId),
				eq(device.status, "active"),
				isNotNull(device.sharingApprovedAt),
				isNotNull(device.sharingPublicKey),
			),
		);
}

const DISABLED: RosterFaceSharing = { enabled: false, recipients: [], templates: [], wrapRequests: [] };

/** The roster's sharing block: templates for this kiosk's students, sealed to this kiosk. */
/** Joins a face template to the key wrap a given kiosk holds for its current version. */
function heldBy(deviceId: string) {
	return and(
		eq(faceKeyWrap.studentId, faceTemplateBlob.studentId),
		eq(faceKeyWrap.deviceId, deviceId),
		eq(faceKeyWrap.blobVersion, faceTemplateBlob.version),
	);
}

export async function rosterFaceSharing(
	target: AuthenticatedDevice,
	settings: OrganisationSettings,
	studentIds: string[],
	options: { withCiphertext?: boolean } = {},
): Promise<RosterFaceSharing> {
	if (!sharingActive(settings) || !approved(target)) return DISABLED;
	const withCiphertext = options.withCiphertext ?? true;
	const recipients = (await approvedDevices(target.organizationId)).map((d) => ({
		deviceId: d.id,
		publicKey: d.publicKey as string,
	}));

	const templates = studentIds.length
		? await db
				.select({
					studentId: faceTemplateBlob.studentId,
					version: faceTemplateBlob.version,
					nonce: faceTemplateBlob.nonce,
					ciphertext: withCiphertext ? faceTemplateBlob.ciphertext : sql<string>`''`,
					ephemeral: faceKeyWrap.ephemeral,
					sealed: faceKeyWrap.sealed,
				})
				.from(faceTemplateBlob)
				.innerJoin(faceKeyWrap, heldBy(target.id))
				.innerJoin(student, eq(student.id, faceTemplateBlob.studentId))
				.where(
					and(
						eq(faceTemplateBlob.organizationId, target.organizationId),
						inArray(faceTemplateBlob.studentId, studentIds),
						eq(student.biometricConsent, true),
						eq(student.consentCoversSharing, true),
						isNull(student.archivedAt),
					),
				)
				.orderBy(faceTemplateBlob.studentId)
		: [];

	// Blobs this kiosk can open, and the approved kiosks that are still waiting for their key.
	const held = await db
		.select({ studentId: faceTemplateBlob.studentId, version: faceTemplateBlob.version })
		.from(faceTemplateBlob)
		.innerJoin(faceKeyWrap, heldBy(target.id))
		.where(
			and(
				eq(faceTemplateBlob.organizationId, target.organizationId),
				or(
					studentIds.length ? inArray(faceTemplateBlob.studentId, studentIds) : sql`false`,
					eq(faceTemplateBlob.sourceDeviceId, target.id),
				),
			),
		);
	const wrapRequests: RosterFaceSharing["wrapRequests"] = [];
	if (held.length && recipients.length > 1) {
		const existing = await db
			.select({
				studentId: faceKeyWrap.studentId,
				deviceId: faceKeyWrap.deviceId,
				version: faceKeyWrap.blobVersion,
			})
			.from(faceKeyWrap)
			.where(
				and(
					eq(faceKeyWrap.organizationId, target.organizationId),
					inArray(
						faceKeyWrap.studentId,
						held.map((h) => h.studentId),
					),
				),
			);
		const have = new Set(existing.map((w) => `${w.studentId}:${w.deviceId}:${w.version}`));
		outer: for (const blob of held) {
			for (const recipient of recipients) {
				if (recipient.deviceId === target.id) continue;
				if (have.has(`${blob.studentId}:${recipient.deviceId}:${blob.version}`)) continue;
				wrapRequests.push({ studentId: blob.studentId, version: blob.version, ...recipient });
				if (wrapRequests.length >= WRAP_REQUEST_LIMIT) break outer;
			}
		}
	}
	return { enabled: true, recipients, templates, wrapRequests };
}

// ---------- Device uploads ----------

async function assertCanShare(target: AuthenticatedDevice) {
	const settings = await getSettings(target.organizationId);
	if (!sharingActive(settings)) throw conflict("Face template sharing is turned off for this organisation.");
	if (!approved(target)) throw conflict("This kiosk hasn't been approved for face template sharing.");
}

export async function uploadFaceTemplates(target: AuthenticatedDevice, input: FaceTemplateUpload) {
	await assertCanShare(target);
	const [row] = await db
		.select({
			consent: student.biometricConsent,
			sharing: student.consentCoversSharing,
			archivedAt: student.archivedAt,
		})
		.from(student)
		.where(and(eq(student.organizationId, target.organizationId), eq(student.id, input.studentId)));
	if (!row) throw notFound("Student");
	if (row.archivedAt || !row.consent || !row.sharing) {
		throw conflict("This student hasn't agreed to their face template being used on other kiosks.");
	}
	const recipients = new Set((await approvedDevices(target.organizationId)).map((d) => d.id));
	const seen = new Set<string>();
	const wraps = input.wraps.filter((w) => {
		if (!recipients.has(w.deviceId) || seen.has(w.deviceId)) return false;
		seen.add(w.deviceId);
		return true;
	});
	if (!wraps.length) throw badRequest("None of the sealed keys are for an approved kiosk.");
	await db.transaction(async (tx) => {
		await tx
			.insert(faceTemplateBlob)
			.values({
				organizationId: target.organizationId,
				studentId: input.studentId,
				version: input.version,
				nonce: input.nonce,
				ciphertext: input.ciphertext,
				sourceDeviceId: target.id,
			})
			.onConflictDoUpdate({
				target: faceTemplateBlob.studentId,
				set: {
					version: input.version,
					nonce: input.nonce,
					ciphertext: input.ciphertext,
					sourceDeviceId: target.id,
					updatedAt: new Date(),
				},
			});
		await tx.delete(faceKeyWrap).where(eq(faceKeyWrap.studentId, input.studentId));
		await tx.insert(faceKeyWrap).values(
			wraps.map((w) => ({
				organizationId: target.organizationId,
				studentId: input.studentId,
				deviceId: w.deviceId,
				blobVersion: input.version,
				ephemeral: w.ephemeral,
				sealed: w.sealed,
			})),
		);
		await auditDevice(tx, target.organizationId, target, {
			action: "device.face_template_shared",
			entityType: "student",
			entityId: input.studentId,
			metadata: { kiosks: wraps.length },
		});
	});
	return { kiosks: wraps.length };
}

export async function uploadFaceWraps(target: AuthenticatedDevice, input: z.infer<typeof faceWrapsSchema>) {
	await assertCanShare(target);
	const recipients = new Set((await approvedDevices(target.organizationId)).map((d) => d.id));
	const studentIds = [...new Set(input.wraps.map((w) => w.studentId))];
	// Only a kiosk that already holds the current key for a student can pass it on.
	const held = await db
		.select({ studentId: faceTemplateBlob.studentId, version: faceTemplateBlob.version })
		.from(faceTemplateBlob)
		.innerJoin(faceKeyWrap, heldBy(target.id))
		.where(
			and(
				eq(faceTemplateBlob.organizationId, target.organizationId),
				inArray(faceTemplateBlob.studentId, studentIds),
			),
		);
	const current = new Map(held.map((h) => [h.studentId, h.version]));
	const accepted = input.wraps.filter(
		(w) => current.get(w.studentId) === w.version && recipients.has(w.deviceId) && w.deviceId !== target.id,
	);
	for (const w of accepted) {
		await db
			.insert(faceKeyWrap)
			.values({
				organizationId: target.organizationId,
				studentId: w.studentId,
				deviceId: w.deviceId,
				blobVersion: w.version,
				ephemeral: w.ephemeral,
				sealed: w.sealed,
			})
			.onConflictDoUpdate({
				target: [faceKeyWrap.studentId, faceKeyWrap.deviceId],
				set: { blobVersion: w.version, ephemeral: w.ephemeral, sealed: w.sealed, createdAt: new Date() },
			});
	}
	return { accepted: accepted.length };
}

/** A kiosk deleted a student's face: the shared copy goes too. Any active kiosk may ask for this. */
export async function deleteFaceTemplatesFromDevice(
	target: AuthenticatedDevice,
	input: z.infer<typeof faceTemplateDeleteSchema>,
) {
	const deleted = await db.transaction(async (tx) => {
		const removed = await deleteSharedTemplates(tx, target.organizationId, input.studentId);
		if (removed) {
			await auditDevice(tx, target.organizationId, target, {
				action: "device.face_template_unshared",
				entityType: "student",
				entityId: input.studentId,
			});
		}
		return removed;
	});
	return { deleted };
}

/** Removes the shared copy and every sealed key for it. Kiosks drop theirs on their next roster. */
export async function deleteSharedTemplates(executor: Executor, organizationId: string, studentId: string) {
	const rows = await executor
		.delete(faceTemplateBlob)
		.where(
			and(eq(faceTemplateBlob.organizationId, organizationId), eq(faceTemplateBlob.studentId, studentId)),
		)
		.returning({ studentId: faceTemplateBlob.studentId });
	return rows.length > 0;
}

// ---------- Management ----------

export const faceSharingSchema = z.object({
	enabled: z.boolean(),
	/** The organisation's DPIA covers templates on more than one kiosk. Needed to turn it on. */
	assessmentConfirmed: z.boolean().optional(),
});

export async function setFaceSharing(ctx: MemberContext, input: z.infer<typeof faceSharingSchema>) {
	assertCan(ctx, "settings.manage");
	const settings = await getSettings(ctx.organizationId);
	if (input.enabled && !settings.biometricEnabled) {
		throw badRequest("Turn on face check-in first.");
	}
	if (input.enabled && !input.assessmentConfirmed) {
		throw badRequest("Confirm that your data protection impact assessment covers sharing between kiosks.");
	}
	if (input.enabled === settings.faceSharingEnabled) return;
	await db.transaction(async (tx) => {
		await tx
			.update(organizationSettings)
			.set(
				input.enabled
					? {
							faceSharingEnabled: true,
							faceSharingConfirmedAt: new Date(),
							faceSharingConfirmedBy: ctx.userId,
						}
					: { faceSharingEnabled: false },
			)
			.where(eq(organizationSettings.organizationId, ctx.organizationId));
		if (!input.enabled) {
			await tx.delete(faceTemplateBlob).where(eq(faceTemplateBlob.organizationId, ctx.organizationId));
		}
		await audit(tx, ctx, {
			action: input.enabled ? "face_sharing.enabled" : "face_sharing.disabled",
			entityType: "organisation",
			entityId: ctx.organizationId,
		});
	});
}

export async function setDeviceSharing(ctx: MemberContext, deviceId: string, approve: boolean) {
	assertCan(ctx, "devices.manage");
	const [target] = await db
		.select()
		.from(device)
		.where(and(eq(device.organizationId, ctx.organizationId), eq(device.id, deviceId)));
	if (!target) throw notFound("Device");
	if (approve) {
		if (target.status !== "active") throw conflict("Revoked devices can't be approved.");
		if (!target.sharingPublicKey) {
			throw conflict("This kiosk hasn't sent its key yet. Update and reconnect it, then try again.");
		}
		const settings = await getSettings(ctx.organizationId);
		if (!sharingActive(settings)) throw conflict("Turn on face template sharing first.");
	}
	if (Boolean(target.sharingApprovedAt) === approve) return;
	await db.transaction(async (tx) => {
		await tx
			.update(device)
			.set(
				approve
					? { sharingApprovedAt: new Date(), sharingApprovedBy: ctx.userId }
					: { sharingApprovedAt: null, sharingApprovedBy: null },
			)
			.where(eq(device.id, deviceId));
		if (!approve) await tx.delete(faceKeyWrap).where(eq(faceKeyWrap.deviceId, deviceId));
		await audit(tx, ctx, {
			action: approve ? "device.sharing_approved" : "device.sharing_removed",
			entityType: "device",
			entityId: deviceId,
			metadata: target.sharingPublicKey ? { fingerprint: keyFingerprint(target.sharingPublicKey) } : {},
		});
	});
}

/** Kiosks holding a key for this student's shared templates. */
export async function sharedKioskCount(organizationId: string, studentId: string) {
	const [row] = await db
		.select({ count: sql<number>`count(*)`.mapWith(Number) })
		.from(faceKeyWrap)
		.innerJoin(faceTemplateBlob, eq(faceTemplateBlob.studentId, faceKeyWrap.studentId))
		.where(
			and(
				eq(faceKeyWrap.organizationId, organizationId),
				eq(faceKeyWrap.studentId, studentId),
				eq(faceKeyWrap.blobVersion, faceTemplateBlob.version),
			),
		);
	return row?.count ?? 0;
}
