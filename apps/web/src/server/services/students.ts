import {
	attendanceRecord,
	classSession,
	consentRecord,
	device,
	group,
	groupMember,
	sessionAttendee,
	student,
	studentEnrolment,
	studentPin,
	user,
} from "@attendai/db/schema";
import { displayName } from "@attendai/shared/attendance";
import { csvRecords, toCsv } from "@attendai/shared/csv";
import { studentFields } from "@attendai/shared/inputs";
import { validatePin } from "@attendai/shared/pin";
import {
	and,
	asc,
	count,
	desc,
	eq,
	exists,
	ilike,
	inArray,
	isNotNull,
	isNull,
	or,
	type SQL,
	sql,
} from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { hashSecret } from "../crypto";
import { badRequest, conflict, forbidden, notFound } from "../http";
import { accessibleGroupIds, assertGroupAccess, assertStudentAccess } from "../scope";
import { deleteSharedTemplates, sharingActive } from "./face-sharing";
import { getSettings } from "./organisation";
import { refreshUpcomingAttendees } from "./sessions";
import { summaryByStudent } from "./stats";

export const studentInputSchema = z.object({
	givenName: studentFields.givenName,
	familyName: studentFields.familyName.default(""),
	code: studentFields.code.optional(),
	email: studentFields.email.optional(),
	notes: studentFields.notes.optional(),
	groupIds: studentFields.groupIds.optional(),
});
export type StudentInput = z.infer<typeof studentInputSchema>;

/** Partial updates must not fall back to creation defaults, or omitted fields would be reset. */
export const studentUpdateSchema = studentInputSchema
	.extend({ familyName: studentFields.familyName })
	.partial();

export const studentListSchema = z.object({
	q: z.string().trim().max(80).optional(),
	groupId: z.string().optional(),
	status: z.enum(["active", "archived", "all"]).default("active"),
	biometric: z.enum(["consented", "not_consented", "enrolled"]).optional(),
	sort: z.enum(["name", "code", "created", "attendance"]).default("name"),
	dir: z.enum(["asc", "desc"]).default("asc"),
	page: z.coerce.number().int().min(1).default(1),
	pageSize: z.coerce.number().int().min(10).max(100).default(25),
});

async function generateCode(organizationId: string): Promise<string> {
	for (let attempt = 0; attempt < 20; attempt++) {
		const code = String(Math.floor(100000 + Math.random() * 900000));
		const [existing] = await db
			.select({ id: student.id })
			.from(student)
			.where(and(eq(student.organizationId, organizationId), eq(student.code, code)));
		if (!existing) return code;
	}
	throw conflict("Could not allocate a student code. Try again.");
}

export async function listStudents(ctx: MemberContext, query: z.infer<typeof studentListSchema>) {
	assertCan(ctx, "students.read");
	const groups = await accessibleGroupIds(ctx);
	const where: SQL[] = [eq(student.organizationId, ctx.organizationId)];
	if (query.status === "active") where.push(isNull(student.archivedAt));
	if (query.status === "archived") where.push(isNotNull(student.archivedAt));
	if (query.q) {
		const term = `%${query.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
		const nameMatch = or(
			ilike(student.givenName, term),
			ilike(student.familyName, term),
			ilike(student.code, term),
			ilike(sql`${student.givenName} || ' ' || ${student.familyName}`, term),
		);
		if (nameMatch) where.push(nameMatch);
	}
	const inGroups = (ids: string[]) =>
		exists(
			db
				.select({ one: sql`1` })
				.from(groupMember)
				.where(
					and(
						eq(groupMember.studentId, student.id),
						isNull(groupMember.leftAt),
						inArray(groupMember.groupId, ids),
					),
				),
		);
	if (query.groupId) where.push(inGroups([query.groupId]));
	if (groups) where.push(groups.length ? inGroups(groups) : sql`false`);
	if (query.biometric === "consented") where.push(eq(student.biometricConsent, true));
	if (query.biometric === "not_consented") where.push(eq(student.biometricConsent, false));
	if (query.biometric === "enrolled") {
		where.push(
			exists(
				db
					.select({ one: sql`1` })
					.from(studentEnrolment)
					.where(and(eq(studentEnrolment.studentId, student.id), isNull(studentEnrolment.removedAt))),
			),
		);
	}

	const direction = query.dir === "asc" ? asc : desc;
	const order =
		query.sort === "code"
			? [direction(student.code)]
			: query.sort === "created"
				? [direction(student.createdAt)]
				: [direction(student.familyName), direction(student.givenName)];

	const [[{ total } = { total: 0 }], firstRows] = await Promise.all([
		db
			.select({ total: count() })
			.from(student)
			.where(and(...where)),
		db
			.select({
				id: student.id,
				code: student.code,
				givenName: student.givenName,
				familyName: student.familyName,
				email: student.email,
				biometricConsent: student.biometricConsent,
				archivedAt: student.archivedAt,
				createdAt: student.createdAt,
			})
			.from(student)
			.where(and(...where))
			// The id makes the order total, so two students with the same name aren't repeated or skipped across pages.
			.orderBy(...order, student.id)
			.limit(query.sort === "attendance" ? 2000 : query.pageSize)
			.offset(query.sort === "attendance" ? 0 : (query.page - 1) * query.pageSize),
	]);
	let rows = firstRows;

	const stats = await summaryByStudent(db, {
		organizationId: ctx.organizationId,
		studentIds: rows.map((r) => r.id),
	});
	if (query.sort === "attendance") {
		rows = rows
			.sort((a, b) => {
				const left = stats.get(a.id)?.rate ?? -1;
				const right = stats.get(b.id)?.rate ?? -1;
				return query.dir === "asc" ? left - right : right - left;
			})
			.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
	}

	const ids = rows.map((r) => r.id);
	const [memberships, enrolments, pins] = ids.length
		? await Promise.all([
				db
					.select({
						studentId: groupMember.studentId,
						groupId: group.id,
						name: group.name,
						colour: group.colour,
					})
					.from(groupMember)
					.innerJoin(group, eq(group.id, groupMember.groupId))
					.where(and(inArray(groupMember.studentId, ids), isNull(groupMember.leftAt))),
				db
					.select({ studentId: studentEnrolment.studentId })
					.from(studentEnrolment)
					.where(and(inArray(studentEnrolment.studentId, ids), isNull(studentEnrolment.removedAt))),
				db
					.select({ studentId: studentPin.studentId })
					.from(studentPin)
					.where(inArray(studentPin.studentId, ids)),
			])
		: [[], [], []];

	return {
		total,
		page: query.page,
		pageSize: query.pageSize,
		items: rows.map((row) => ({
			...row,
			name: `${row.givenName} ${row.familyName}`.trim(),
			groups: memberships.filter((m) => m.studentId === row.id),
			enrolled: enrolments.some((e) => e.studentId === row.id),
			hasPin: pins.some((p) => p.studentId === row.id),
			attendance: stats.get(row.id) ?? null,
		})),
	};
}

export async function getStudent(ctx: MemberContext, studentId: string) {
	assertCan(ctx, "students.read");
	const row = await getStudentRow(ctx, studentId);
	await assertStudentAccess(ctx, studentId);

	const [memberships, consents, enrolments, pin, history, stats] = await Promise.all([
		db
			.select({
				id: groupMember.id,
				groupId: group.id,
				name: group.name,
				colour: group.colour,
				joinedAt: groupMember.joinedAt,
				leftAt: groupMember.leftAt,
			})
			.from(groupMember)
			.innerJoin(group, eq(group.id, groupMember.groupId))
			.where(and(eq(groupMember.organizationId, ctx.organizationId), eq(groupMember.studentId, studentId)))
			.orderBy(desc(groupMember.joinedAt)),
		db
			.select({
				id: consentRecord.id,
				action: consentRecord.action,
				kind: consentRecord.kind,
				coversSharing: consentRecord.coversSharing,
				evidence: consentRecord.evidence,
				method: consentRecord.method,
				noticeVersion: consentRecord.noticeVersion,
				createdAt: consentRecord.createdAt,
				recordedBy: user.name,
			})
			.from(consentRecord)
			.leftJoin(user, eq(user.id, consentRecord.recordedBy))
			.where(
				and(eq(consentRecord.organizationId, ctx.organizationId), eq(consentRecord.studentId, studentId)),
			)
			.orderBy(desc(consentRecord.createdAt)),
		db
			.select({
				deviceId: studentEnrolment.deviceId,
				deviceName: device.name,
				modelId: studentEnrolment.modelId,
				enrolledAt: studentEnrolment.enrolledAt,
				removedAt: studentEnrolment.removedAt,
			})
			.from(studentEnrolment)
			.innerJoin(device, eq(device.id, studentEnrolment.deviceId))
			.where(
				and(
					eq(studentEnrolment.organizationId, ctx.organizationId),
					eq(studentEnrolment.studentId, studentId),
				),
			),
		db
			.select({ setAt: studentPin.setAt, version: studentPin.version })
			.from(studentPin)
			.where(eq(studentPin.studentId, studentId)),
		db
			.select({
				sessionId: classSession.id,
				title: classSession.title,
				startsAt: classSession.startsAt,
				sessionStatus: classSession.status,
				groupName: group.name,
				status: attendanceRecord.status,
				method: attendanceRecord.method,
				checkedInAt: attendanceRecord.checkedInAt,
				manuallyOverridden: attendanceRecord.manuallyOverridden,
			})
			.from(sessionAttendee)
			.innerJoin(classSession, eq(classSession.id, sessionAttendee.sessionId))
			.leftJoin(group, eq(group.id, classSession.groupId))
			.leftJoin(
				attendanceRecord,
				and(
					eq(attendanceRecord.sessionId, sessionAttendee.sessionId),
					eq(attendanceRecord.studentId, studentId),
				),
			)
			.where(
				and(
					eq(sessionAttendee.organizationId, ctx.organizationId),
					eq(sessionAttendee.studentId, studentId),
					sql`${classSession.startsAt} <= now() + interval '14 days'`,
				),
			)
			.orderBy(desc(classSession.startsAt))
			.limit(100),
		summaryByStudent(db, { organizationId: ctx.organizationId, studentIds: [studentId] }),
	]);

	return {
		...row,
		name: `${row.givenName} ${row.familyName}`.trim(),
		displayName: displayName(row.givenName, row.familyName),
		groups: memberships,
		consents,
		enrolments,
		pin: pin[0] ?? null,
		history,
		attendance: stats.get(studentId) ?? null,
	};
}

async function syncGroups(ctx: MemberContext, studentId: string, groupIds: string[], refresh = true) {
	const [found, scoped, current] = await Promise.all([
		groupIds.length
			? db
					.select({ id: group.id })
					.from(group)
					.where(and(eq(group.organizationId, ctx.organizationId), inArray(group.id, groupIds)))
			: [],
		accessibleGroupIds(ctx),
		db
			.select({ id: groupMember.id, groupId: groupMember.groupId })
			.from(groupMember)
			.where(
				and(
					eq(groupMember.organizationId, ctx.organizationId),
					eq(groupMember.studentId, studentId),
					isNull(groupMember.leftAt),
				),
			),
	]);
	// The same checks as assertGroupAccess, for every group at once.
	if (found.length !== new Set(groupIds).size) throw notFound("Group");
	if (scoped && groupIds.some((id) => !scoped.includes(id))) {
		throw forbidden("You are not assigned to this group.");
	}
	const toAdd = groupIds.filter((id) => !current.some((m) => m.groupId === id));
	const toRemove = current.filter(
		(m) => !groupIds.includes(m.groupId) && (!scoped || scoped.includes(m.groupId)),
	);
	if (toAdd.length) {
		await db
			.insert(groupMember)
			.values(toAdd.map((groupId) => ({ organizationId: ctx.organizationId, groupId, studentId })));
	}
	if (toRemove.length) {
		await db
			.update(groupMember)
			.set({ leftAt: new Date() })
			.where(
				inArray(
					groupMember.id,
					toRemove.map((m) => m.id),
				),
			);
	}
	if (!refresh) return;
	for (const groupId of [...toAdd, ...toRemove.map((m) => m.groupId)]) {
		await refreshUpcomingAttendees(ctx.organizationId, groupId);
	}
}

/** `refreshAttendees: false` lets a bulk import refresh session attendees once at the end. */
export async function createStudent(
	ctx: MemberContext,
	input: StudentInput,
	options: { refreshAttendees?: boolean } = {},
) {
	assertCan(ctx, "students.write");
	const groups = await accessibleGroupIds(ctx);
	if (groups && !(input.groupIds ?? []).some((id) => groups.includes(id))) {
		throw badRequest("Add the student to at least one of your groups.");
	}
	const code = input.code ? input.code.toUpperCase() : await generateCode(ctx.organizationId);
	const [duplicate] = await db
		.select({ id: student.id })
		.from(student)
		.where(and(eq(student.organizationId, ctx.organizationId), eq(student.code, code)));
	if (duplicate) throw conflict(`Another student already uses the code ${code}.`);
	const [created] = await db
		.insert(student)
		.values({
			organizationId: ctx.organizationId,
			code,
			givenName: input.givenName,
			familyName: input.familyName,
			email: input.email || null,
			notes: input.notes || null,
		})
		.returning();
	if (!created) throw new Error("Student was not created");
	if (input.groupIds?.length) {
		await syncGroups(ctx, created.id, input.groupIds, options.refreshAttendees ?? true);
	}
	await audit(db, ctx, { action: "student.created", entityType: "student", entityId: created.id });
	return created;
}

export async function updateStudent(ctx: MemberContext, studentId: string, input: Partial<StudentInput>) {
	assertCan(ctx, "students.write");
	await getStudentRow(ctx, studentId);
	await assertStudentAccess(ctx, studentId);
	if (input.code) {
		const code = input.code.toUpperCase();
		const [duplicate] = await db
			.select({ id: student.id })
			.from(student)
			.where(and(eq(student.organizationId, ctx.organizationId), eq(student.code, code)));
		if (duplicate && duplicate.id !== studentId)
			throw conflict(`Another student already uses the code ${code}.`);
	}
	const [updated] = await db
		.update(student)
		.set({
			...(input.givenName !== undefined && { givenName: input.givenName }),
			...(input.familyName !== undefined && { familyName: input.familyName }),
			...(input.code && { code: input.code.toUpperCase() }),
			...(input.email !== undefined && { email: input.email || null }),
			...(input.notes !== undefined && { notes: input.notes || null }),
		})
		.where(and(eq(student.organizationId, ctx.organizationId), eq(student.id, studentId)))
		.returning();
	if (input.groupIds) await syncGroups(ctx, studentId, input.groupIds);
	await audit(db, ctx, {
		action: "student.updated",
		entityType: "student",
		entityId: studentId,
		metadata: { fields: Object.keys(input) },
	});
	return updated;
}

async function getStudentRow(ctx: MemberContext, studentId: string) {
	const [row] = await db
		.select()
		.from(student)
		.where(and(eq(student.organizationId, ctx.organizationId), eq(student.id, studentId)));
	if (!row) throw notFound("Student");
	return row;
}

export async function setArchived(ctx: MemberContext, studentId: string, archived: boolean) {
	assertCan(ctx, "students.archive");
	await getStudentRow(ctx, studentId);
	await db.transaction(async (tx) => {
		await tx
			.update(student)
			.set({ archivedAt: archived ? new Date() : null })
			.where(and(eq(student.organizationId, ctx.organizationId), eq(student.id, studentId)));
		if (archived) {
			await deleteSharedTemplates(tx, ctx.organizationId, studentId);
			await tx.delete(sessionAttendee).where(
				and(
					eq(sessionAttendee.organizationId, ctx.organizationId),
					eq(sessionAttendee.studentId, studentId),
					inArray(
						sessionAttendee.sessionId,
						tx
							.select({ id: classSession.id })
							.from(classSession)
							.where(
								and(
									eq(classSession.organizationId, ctx.organizationId),
									eq(classSession.status, "scheduled"),
								),
							),
					),
				),
			);
		}
		await audit(tx, ctx, {
			action: archived ? "student.archived" : "student.restored",
			entityType: "student",
			entityId: studentId,
		});
	});
	if (!archived) {
		const memberships = await db
			.select({ groupId: groupMember.groupId })
			.from(groupMember)
			.where(and(eq(groupMember.studentId, studentId), isNull(groupMember.leftAt)));
		for (const m of memberships) await refreshUpcomingAttendees(ctx.organizationId, m.groupId);
	}
}

export async function setPin(ctx: MemberContext, studentId: string, pin: string) {
	assertCan(ctx, "students.pin");
	await getStudentRow(ctx, studentId);
	await assertStudentAccess(ctx, studentId);
	const problem = validatePin(pin);
	if (problem) throw badRequest(problem);
	const [serverHash, offlineVerifier] = await Promise.all([hashSecret(pin), hashSecret(pin)]);
	await db.transaction(async (tx) => {
		await tx
			.insert(studentPin)
			.values({
				studentId,
				organizationId: ctx.organizationId,
				serverHash,
				offlineVerifier,
				setBy: ctx.userId,
			})
			.onConflictDoUpdate({
				target: studentPin.studentId,
				set: {
					serverHash,
					offlineVerifier,
					setBy: ctx.userId,
					setAt: new Date(),
					version: sql`${studentPin.version} + 1`,
				},
			});
		await audit(tx, ctx, { action: "student.pin_set", entityType: "student", entityId: studentId });
	});
}

export async function clearPin(ctx: MemberContext, studentId: string) {
	assertCan(ctx, "students.pin");
	await getStudentRow(ctx, studentId);
	await assertStudentAccess(ctx, studentId);
	await db.transaction(async (tx) => {
		await tx
			.delete(studentPin)
			.where(and(eq(studentPin.organizationId, ctx.organizationId), eq(studentPin.studentId, studentId)));
		await audit(tx, ctx, { action: "student.pin_removed", entityType: "student", entityId: studentId });
	});
}

export const consentSchema = z.object({
	action: z.enum(["granted", "withdrawn"]),
	evidence: z.string().trim().max(200).optional(),
	confirmAdult: z.boolean().optional(),
	/** The signed form also covers the organisation's other kiosks. */
	coversSharing: z.boolean().optional(),
	/** "sharing" adds or removes only the other-kiosks part, leaving face check-in itself as it is. */
	scope: z.enum(["all", "sharing"]).default("all"),
});

export async function recordConsent(
	ctx: MemberContext,
	studentId: string,
	input: z.input<typeof consentSchema>,
) {
	assertCan(ctx, "consent.manage");
	const row = await getStudentRow(ctx, studentId);
	await assertStudentAccess(ctx, studentId);
	if (input.scope === "sharing") return recordSharingConsent(ctx, row, input);
	if (input.action === "granted" && !input.confirmAdult) {
		throw badRequest("Confirm that the participant is a consenting adult volunteer.");
	}
	// Staff can only grant consent from a signed paper form. Otherwise the student agrees on their own link.
	if (input.action === "granted" && (input.evidence ?? "").trim().length < 3) {
		throw badRequest("Add the reference of their signed consent form.");
	}
	if (row.biometricConsent === (input.action === "granted")) return;
	const granted = input.action === "granted";
	const coversSharing =
		granted && Boolean(input.coversSharing) && sharingActive(await getSettings(ctx.organizationId));
	const now = new Date();
	await db.transaction(async (tx) => {
		await tx.insert(consentRecord).values({
			organizationId: ctx.organizationId,
			studentId,
			action: input.action,
			method: granted ? "paper_form" : "staff",
			evidence: input.evidence || null,
			coversSharing,
			recordedBy: ctx.userId,
			createdAt: now,
		});
		await tx
			.update(student)
			.set({ biometricConsent: granted, consentCoversSharing: coversSharing, consentUpdatedAt: now })
			.where(and(eq(student.organizationId, ctx.organizationId), eq(student.id, studentId)));
		if (!granted) await deleteSharedTemplates(tx, ctx.organizationId, studentId);
		await audit(tx, ctx, {
			action: `consent.${input.action}`,
			entityType: "student",
			entityId: studentId,
			metadata: coversSharing ? { coversSharing } : {},
		});
	});
}

/** Adds or removes consent to use the student's template on the organisation's other kiosks. */
async function recordSharingConsent(
	ctx: MemberContext,
	row: typeof student.$inferSelect,
	input: z.input<typeof consentSchema>,
) {
	const granted = input.action === "granted";
	if (granted) {
		if (!row.biometricConsent) throw badRequest("Record their consent to face check-in first.");
		if (!sharingActive(await getSettings(ctx.organizationId))) {
			throw badRequest("Face template sharing is turned off for this organisation.");
		}
		if ((input.evidence ?? "").trim().length < 3)
			throw badRequest("Add the reference of their signed consent form.");
	}
	if (row.consentCoversSharing === granted) return;
	const now = new Date();
	await db.transaction(async (tx) => {
		await tx.insert(consentRecord).values({
			organizationId: ctx.organizationId,
			studentId: row.id,
			kind: "sharing",
			action: input.action,
			method: granted ? "paper_form" : "staff",
			evidence: input.evidence || null,
			coversSharing: granted,
			recordedBy: ctx.userId,
			createdAt: now,
		});
		await tx
			.update(student)
			.set({ consentCoversSharing: granted, consentUpdatedAt: now })
			.where(and(eq(student.organizationId, ctx.organizationId), eq(student.id, row.id)));
		if (!granted) await deleteSharedTemplates(tx, ctx.organizationId, row.id);
		await audit(tx, ctx, {
			action: `consent.sharing_${input.action}`,
			entityType: "student",
			entityId: row.id,
		});
	});
}

const importRowSchema = z.object({
	given_name: z.string().trim().min(1, "Given name is required").max(80),
	family_name: z.string().trim().max(80).default(""),
	code: z
		.string()
		.trim()
		.max(24)
		.regex(/^[A-Za-z0-9-]*$/, "Code may only contain letters, numbers and hyphens")
		.default(""),
	email: z.union([z.literal(""), z.email("Email address is not valid")]).default(""),
	notes: z.string().trim().max(2000).default(""),
});

export async function importStudents(
	ctx: MemberContext,
	input: { csv: string; groupId?: string; commit: boolean },
) {
	assertCan(ctx, "students.import");
	if (input.groupId) await assertGroupAccess(ctx, input.groupId);
	const { headers, records } = csvRecords(input.csv);
	if (!headers.includes("given_name")) {
		throw badRequest("The file needs a given_name column. Download the template to see the expected format.");
	}
	if (records.length > 2000) throw badRequest("Import up to 2,000 students at a time.");

	const existing = new Set(
		(
			await db
				.select({ code: student.code })
				.from(student)
				.where(eq(student.organizationId, ctx.organizationId))
		).map((r) => r.code),
	);
	const seen = new Set<string>();
	const rows = records.map((record, index) => {
		const parsed = importRowSchema.safeParse(record);
		const errors = parsed.success ? [] : parsed.error.issues.map((i) => i.message);
		const code = parsed.success ? parsed.data.code.toUpperCase() : "";
		if (code) {
			if (existing.has(code)) errors.push(`Code ${code} is already in use`);
			if (seen.has(code)) errors.push(`Code ${code} appears more than once`);
			seen.add(code);
		}
		return { line: index + 2, data: parsed.success ? { ...parsed.data, code } : null, errors };
	});
	const valid = rows.filter((r) => r.errors.length === 0 && r.data);
	if (!input.commit)
		return { total: rows.length, valid: valid.length, rows: rows.slice(0, 200), imported: 0 };
	if (valid.length !== rows.length) throw badRequest("Fix the highlighted rows before importing.");

	let imported = 0;
	for (const row of valid) {
		if (!row.data) continue;
		await createStudent(
			ctx,
			{
				givenName: row.data.given_name,
				familyName: row.data.family_name,
				code: row.data.code || undefined,
				email: row.data.email || undefined,
				notes: row.data.notes || undefined,
				groupIds: input.groupId ? [input.groupId] : undefined,
			},
			{ refreshAttendees: false },
		);
		imported += 1;
	}
	if (input.groupId && imported) await refreshUpcomingAttendees(ctx.organizationId, input.groupId);
	await audit(db, ctx, { action: "students.imported", entityType: "student", metadata: { count: imported } });
	return { total: rows.length, valid: valid.length, rows: [], imported };
}

export async function exportStudentsCsv(ctx: MemberContext, includeArchived: boolean) {
	assertCan(ctx, "students.export");
	const list = await listStudents(ctx, {
		status: includeArchived ? "all" : "active",
		sort: "name",
		dir: "asc",
		page: 1,
		pageSize: 100,
	});
	const all = [...list.items];
	for (let page = 2; (page - 1) * 100 < list.total; page++) {
		const next = await listStudents(ctx, {
			status: includeArchived ? "all" : "active",
			sort: "name",
			dir: "asc",
			page,
			pageSize: 100,
		});
		all.push(...next.items);
	}
	await audit(db, ctx, {
		action: "students.exported",
		entityType: "student",
		metadata: { count: all.length },
	});
	return toCsv(
		[
			"code",
			"given_name",
			"family_name",
			"email",
			"groups",
			"biometric_consent",
			"attendance_rate",
			"archived",
		],
		all.map((s) => [
			s.code,
			s.givenName,
			s.familyName,
			s.email,
			s.groups.map((g) => g.name).join("; "),
			s.biometricConsent ? "yes" : "no",
			s.attendance?.rate === null || s.attendance?.rate === undefined
				? ""
				: (s.attendance.rate * 100).toFixed(1),
			s.archivedAt ? "yes" : "no",
		]),
	);
}
