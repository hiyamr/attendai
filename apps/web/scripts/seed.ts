import {
	account,
	attendanceCorrection,
	attendanceEvent,
	attendanceRecord,
	auditLog,
	classSession,
	consentRecord,
	device,
	deviceGrant,
	deviceGroup,
	group,
	groupMember,
	groupTutor,
	invitation,
	member,
	notification,
	organization,
	organizationSettings,
	schedule,
	sessionAttendee,
	student,
	studentEnrolment,
	studentPin,
	user,
	userPreference,
} from "@attendai/db/schema";
import { classifyCheckIn } from "@attendai/shared/attendance";
import { validatePin } from "@attendai/shared/pin";
import { expandWeeklyRule, localDateOf } from "@attendai/shared/recurrence";
import { hashPassword } from "better-auth/crypto";
import { inArray } from "drizzle-orm";

import { ENV } from "../src/env.server";
import { canonicalJson, hashSecret, randomToken, sha256 } from "../src/server/crypto";
import { materialiseSchedule } from "../src/server/services/sessions";
import { db } from "../src/services";

const MINUTE = 60_000;
const DAY = 86_400_000;
const TIMEZONE = "Europe/London";
const DEFAULT_PASSWORD = "attendai-demo-2026";
const ORG_SLUGS = ["northfield-tutoring", "riverside-training"];
const SEED_EMAILS = [
	"owner@northfield.test",
	"admin@northfield.test",
	"tutor@northfield.test",
	"owner@riverside.test",
];
const ONBOARDING_STEPS = ["workspace", "preferences", "group", "students", "device", "session"];

type Colour = "moss" | "clay" | "ink" | "ochre" | "plum" | "slate";
type Status = "present" | "late" | "absent" | "excused";

function mulberry32(seed: number) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const random = mulberry32(20261126);
const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

function uuid(): string {
	const bytes = Array.from({ length: 16 }, () => int(0, 255));
	bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
	bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
	const hex = bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function insertChunked<T>(rows: T[], insert: (chunk: T[]) => Promise<unknown>, size = 500) {
	for (let i = 0; i < rows.length; i += size) await insert(rows.slice(i, i + size));
}

const NORTHFIELD_STUDENTS = [
	"Amara Okafor",
	"Oliver Bennett",
	"Zainab Hussain",
	"Harry Whitfield",
	"Mei Lin Chen",
	"Callum MacLeod",
	"Aisha Rahman",
	"Jack Thornton",
	"Priyanka Desai",
	"Thomas Evans",
	"Chloe Davies",
	"Kwame Mensah",
	"Isla Robertson",
	"Yusuf Ali",
	"Grace O'Connor",
	"Rhys Llewellyn",
	"Fatima Begum",
	"Leo Fitzgerald",
	"Sofia Novak",
	"Daniel Osei",
	"Hannah Walsh",
	"Arjun Patel",
	"Ellie Morgan",
	"Samuel Adebayo",
	"Niamh Byrne",
	"Ibrahim Khan",
	"Ruby Clarke",
	"Ethan Wright",
	"Leila Haddad",
	"Finlay Stewart",
	"Jasmine Kaur",
	"George Turner",
	"Maya Sharma",
	"Kieran Doyle",
	"Abigail Price",
	"Tomasz Kowalski",
	"Freya Campbell",
	"Nathaniel Brooks",
	"Anya Petrova",
	"Joshua Green",
];

const RIVERSIDE_STUDENTS = [
	"Gareth Pugh",
	"Sunita Mistry",
	"Declan Murphy",
	"Olumide Bakare",
	"Karen Fletcher",
	"Wei Zhang",
	"Shona McIntyre",
	"Marek Nowak",
	"Bethany Hall",
	"Hassan Mahmoud",
	"Lucy Pembroke",
	"Andrew Fraser",
];

type GroupSpec = {
	name: string;
	description: string;
	colour: Colour;
	weekdays: number[];
	startTime: string;
	durationMinutes: number;
};

const NORTHFIELD_GROUPS: GroupSpec[] = [
	{
		name: "GCSE Maths (Year 11)",
		description: "Exam preparation for the higher tier paper.",
		colour: "moss",
		weekdays: [1, 3],
		startTime: "16:00",
		durationMinutes: 90,
	},
	{
		name: "A-level Chemistry",
		description: "Organic chemistry and practical endorsement.",
		colour: "clay",
		weekdays: [2, 4],
		startTime: "17:30",
		durationMinutes: 90,
	},
	{
		name: "English Literature",
		description: "Set texts and essay technique.",
		colour: "ink",
		weekdays: [1, 4],
		startTime: "18:00",
		durationMinutes: 60,
	},
	{
		name: "Year 9 Science",
		description: "Foundations in biology, chemistry and physics.",
		colour: "ochre",
		weekdays: [3, 5],
		startTime: "15:45",
		durationMinutes: 60,
	},
	{
		name: "Adult Numeracy",
		description: "Functional skills maths for adult learners.",
		colour: "plum",
		weekdays: [2, 4],
		startTime: "10:00",
		durationMinutes: 120,
	},
	{
		name: "Saturday Coding Club",
		description: "Python projects for beginners.",
		colour: "slate",
		weekdays: [6],
		startTime: "10:00",
		durationMinutes: 180,
	},
];

const RIVERSIDE_GROUPS: GroupSpec[] = [
	{
		name: "Forklift Safety",
		description: "Counterbalance truck operator course.",
		colour: "moss",
		weekdays: [1, 3, 5],
		startTime: "09:00",
		durationMinutes: 240,
	},
	{
		name: "First Aid at Work",
		description: "Three-day workplace first aid course.",
		colour: "clay",
		weekdays: [2, 4],
		startTime: "13:00",
		durationMinutes: 180,
	},
];

const CORRECTION_REASONS = [
	"Medical appointment, letter provided",
	"Family emergency, confirmed by phone",
	"Checked in at reception desk instead of the kiosk",
	"Arrived on time; kiosk queue delayed check-in",
];

type SeedUser = { id: string; name: string; email: string };

async function createUser(name: string, email: string, passwordHash: string): Promise<SeedUser> {
	const id = uuid();
	const now = new Date();
	await db.insert(user).values({ id, name, email, emailVerified: true, createdAt: now, updatedAt: now });
	await db.insert(account).values({
		id: uuid(),
		accountId: id,
		providerId: "credential",
		userId: id,
		password: passwordHash,
		createdAt: now,
		updatedAt: now,
	});
	await db.insert(userPreference).values({ userId: id }).onConflictDoNothing();
	return { id, name, email };
}

async function createOrganisation(name: string, slug: string, createdAt: Date) {
	const id = uuid();
	await db.insert(organization).values({ id, name, slug, createdAt });
	await db.insert(organizationSettings).values({
		organizationId: id,
		timezone: TIMEZONE,
		biometricEnabled: true,
		onboarding: { completed: ONBOARDING_STEPS, skipped: [], dismissedAt: createdAt.toISOString() },
	});
	return id;
}

async function addMember(organizationId: string, userId: string, role: "owner" | "admin" | "tutor") {
	const id = uuid();
	await db
		.insert(member)
		.values({ id, organizationId, userId, role, createdAt: new Date(Date.now() - 70 * DAY) });
	return id;
}

function uniqueCodes(count: number): string[] {
	const codes = new Set<string>();
	while (codes.size < count) codes.add(String(int(100000, 999999)));
	return [...codes];
}

function seedPin(): string {
	for (;;) {
		const pin = String(int(100000, 999999));
		if (!validatePin(pin)) return pin;
	}
}

type SeededStudent = { id: string; groups: number[] };

async function createStudents(organizationId: string, names: string[], groupCount: number, joinedAt: Date) {
	const codes = uniqueCodes(names.length);
	const rows = names.map((fullName, index) => {
		const [givenName, ...rest] = fullName.split(" ");
		return {
			id: uuid(),
			organizationId,
			code: codes[index] as string,
			givenName: givenName as string,
			familyName: rest.join(" "),
			email: index % 3 === 0 ? `${fullName.toLowerCase().replace(/[^a-z]+/g, ".")}@example.test` : null,
			createdAt: joinedAt,
		};
	});
	await db.insert(student).values(rows);
	return rows.map((row, index) => {
		const groups = new Set([index % groupCount]);
		if (groupCount > 1 && random() < 0.45) groups.add(int(0, groupCount - 1));
		if (groupCount > 2 && random() < 0.15) groups.add(int(0, groupCount - 1));
		return { id: row.id, groups: [...groups] } satisfies SeededStudent;
	});
}

type SessionPlan = {
	organizationId: string;
	groupIndex: number;
	groupId: string;
	scheduleId: string;
	occurrenceDate: string;
	title: string;
	startsAt: Date;
	endsAt: Date;
};

const POLICY = { late: 10, opens: 15, closes: 45 };

function windowFor(startsAt: Date, endsAt: Date) {
	return {
		windowOpensAt: new Date(startsAt.getTime() - POLICY.opens * MINUTE),
		windowClosesAt: new Date(
			Math.min(startsAt.getTime() + POLICY.closes * MINUTE, endsAt.getTime() + 15 * MINUTE),
		),
	};
}

type OrgSeed = {
	organizationId: string;
	groupIds: string[];
	students: SeededStudent[];
	sessions: { id: string; groupIndex: number; startsAt: Date; status: string }[];
	records: number;
	events: number;
};

async function seedOrganisation(options: {
	organizationId: string;
	groups: GroupSpec[];
	studentNames: string[];
	tutorMemberId?: string;
	tutorGroups?: number[];
	device?: { id: string; groupIndexes: number[]; grantId: string };
	consented: Set<number>;
	withdrawn?: { index: number; at: Date };
	decliners: number[];
	actor: SeedUser;
}): Promise<OrgSeed> {
	const now = Date.now();
	const historyStart = new Date(now - 56 * DAY);
	const joinedAt = new Date(now - 70 * DAY);
	const { organizationId } = options;

	const groupIds = options.groups.map(() => uuid());
	await db.insert(group).values(
		options.groups.map((spec, index) => ({
			id: groupIds[index] as string,
			organizationId,
			name: spec.name,
			description: spec.description,
			colour: spec.colour,
			createdAt: joinedAt,
		})),
	);
	if (options.tutorMemberId && options.tutorGroups) {
		const memberId = options.tutorMemberId;
		await db.insert(groupTutor).values(
			options.tutorGroups.map((index) => ({
				organizationId,
				groupId: groupIds[index] as string,
				memberId,
			})),
		);
	}

	const students = await createStudents(
		organizationId,
		options.studentNames,
		options.groups.length,
		joinedAt,
	);
	await db.insert(groupMember).values(
		students.flatMap((s) =>
			s.groups.map((index) => ({
				organizationId,
				groupId: groupIds[index] as string,
				studentId: s.id,
				joinedAt,
			})),
		),
	);

	if (options.device) {
		const deviceId = options.device.id;
		await db.insert(deviceGroup).values(
			options.device.groupIndexes.map((index) => ({
				organizationId,
				deviceId,
				groupId: groupIds[index] as string,
			})),
		);
	}

	const startDate = localDateOf(new Date(now - 63 * DAY), TIMEZONE);
	const scheduleIds = options.groups.map(() => uuid());
	await db.insert(schedule).values(
		options.groups.map((spec, index) => ({
			id: scheduleIds[index] as string,
			organizationId,
			groupId: groupIds[index] as string,
			weekdays: spec.weekdays,
			startTime: spec.startTime,
			durationMinutes: spec.durationMinutes,
			timezone: TIMEZONE,
			startDate,
			endDate: null,
			deviceId: options.device?.groupIndexes.includes(index) ? options.device.id : null,
			createdAt: joinedAt,
		})),
	);

	const plans: SessionPlan[] = options.groups.flatMap((spec, index) =>
		expandWeeklyRule(
			{
				weekdays: spec.weekdays,
				startTime: spec.startTime,
				durationMinutes: spec.durationMinutes,
				timezone: TIMEZONE,
				startDate,
				endDate: null,
			},
			historyStart,
			new Date(now),
		)
			.filter((o) => o.endsAt.getTime() <= now)
			.map((o) => ({
				organizationId,
				groupIndex: index,
				groupId: groupIds[index] as string,
				scheduleId: scheduleIds[index] as string,
				occurrenceDate: o.occurrenceDate,
				title: spec.name,
				startsAt: o.startsAt,
				endsAt: o.endsAt,
			})),
	);
	plans.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

	const cancelled = new Set<number>();
	if (plans.length > 10) {
		cancelled.add(Math.floor(plans.length * 0.3));
		cancelled.add(Math.floor(plans.length * 0.7));
	}
	const cancelReasons = ["Tutor unwell", "Building closed for maintenance"];

	const sessionRows = plans.map((plan, index) => {
		const isCancelled = cancelled.has(index);
		return {
			id: uuid(),
			organizationId,
			groupId: plan.groupId,
			scheduleId: plan.scheduleId,
			occurrenceDate: plan.occurrenceDate,
			title: plan.title,
			startsAt: plan.startsAt,
			endsAt: plan.endsAt,
			status: isCancelled ? ("cancelled" as const) : ("completed" as const),
			lateThresholdMinutes: POLICY.late,
			deviceId: options.device?.groupIndexes.includes(plan.groupIndex) ? options.device.id : null,
			startedAt: isCancelled ? null : plan.startsAt,
			endedAt: isCancelled ? null : plan.endsAt,
			cancelledAt: isCancelled ? new Date(plan.startsAt.getTime() - 6 * 3600_000) : null,
			cancelReason: isCancelled ? (cancelReasons[index > plans.length / 2 ? 1 : 0] ?? null) : null,
			createdAt: joinedAt,
			...windowFor(plan.startsAt, plan.endsAt),
		};
	});
	await insertChunked(sessionRows, (chunk) => db.insert(classSession).values(chunk));

	const attendeeRows: (typeof sessionAttendee.$inferInsert)[] = [];
	const recordRows: (typeof attendanceRecord.$inferInsert & { id: string })[] = [];
	const eventRows: (typeof attendanceEvent.$inferInsert)[] = [];
	const studentIndex = new Map(students.map((s, i) => [s.id, i]));

	for (const session of sessionRows) {
		const groupIndex = options.groups.findIndex((_, i) => groupIds[i] === session.groupId);
		const expected = students.filter((s) => s.groups.includes(groupIndex));
		for (const s of expected) {
			attendeeRows.push({ organizationId, sessionId: session.id, studentId: s.id, source: "group" });
		}
		if (session.status === "cancelled") continue;

		const progress = (session.startsAt.getTime() - historyStart.getTime()) / (now - historyStart.getTime());
		for (const s of expected) {
			const index = studentIndex.get(s.id) ?? 0;
			const declining = options.decliners.includes(index);
			const roll = random();
			let status: Status;
			if (declining) {
				const attendChance = progress > 0.75 ? 0.05 : 0.85 - progress * 0.6;
				status = roll < attendChance ? (random() < 0.25 ? "late" : "present") : "absent";
			} else {
				status = roll < 0.85 ? "present" : roll < 0.92 ? "late" : roll < 0.97 ? "absent" : "excused";
			}
			const recordId = uuid();
			if (status === "absent" || status === "excused") {
				recordRows.push({
					id: recordId,
					organizationId,
					sessionId: session.id,
					studentId: s.id,
					status,
					source: status === "excused" ? "manual" : "system",
					manuallyOverridden: status === "excused",
					updatedBy: status === "excused" ? options.actor.id : null,
					createdAt: session.endsAt,
				});
				continue;
			}
			const checkedInAt =
				status === "late"
					? new Date(session.startsAt.getTime() + int(POLICY.late + 1, 30) * MINUTE)
					: new Date(session.startsAt.getTime() - int(0, POLICY.opens - 1) * MINUTE);
			const onDevice = Boolean(session.deviceId) && random() < 0.85;
			const consentedAt =
				options.consented.has(index) &&
				(!options.withdrawn || options.withdrawn.index !== index || checkedInAt < options.withdrawn.at);
			const method = onDevice ? (consentedAt && random() < 0.7 ? "face" : "pin") : "manual";
			recordRows.push({
				id: recordId,
				organizationId,
				sessionId: session.id,
				studentId: s.id,
				status: classifyCheckIn(checkedInAt, session.startsAt, POLICY.late),
				method,
				checkedInAt,
				source: onDevice ? "device" : "manual",
				manuallyOverridden: !onDevice,
				deviceId: onDevice ? session.deviceId : null,
				updatedBy: onDevice ? null : options.actor.id,
				createdAt: checkedInAt,
			});
			if (onDevice && session.deviceId && options.device) {
				eventRows.push(
					deviceEvent({
						organizationId,
						deviceId: session.deviceId,
						grantId: options.device.grantId,
						sessionId: session.id,
						studentId: s.id,
						method,
						capturedAt: checkedInAt,
						status: classifyCheckIn(checkedInAt, session.startsAt, POLICY.late),
					}),
				);
			}
		}
	}
	await insertChunked(attendeeRows, (chunk) => db.insert(sessionAttendee).values(chunk), 1000);
	await insertChunked(recordRows, (chunk) => db.insert(attendanceRecord).values(chunk));
	await insertChunked(eventRows, (chunk) => db.insert(attendanceEvent).values(chunk));

	for (const scheduleId of scheduleIds) await materialiseSchedule(scheduleId, organizationId);

	return {
		organizationId,
		groupIds,
		students,
		sessions: sessionRows.map((s) => ({
			id: s.id,
			groupIndex: options.groups.findIndex((_, i) => groupIds[i] === s.groupId),
			startsAt: s.startsAt,
			status: s.status,
		})),
		records: recordRows.length,
		events: eventRows.length,
	};
}

function deviceEvent(input: {
	organizationId: string;
	deviceId: string;
	grantId: string;
	sessionId: string;
	studentId: string;
	method: "face" | "pin" | "manual";
	capturedAt: Date;
	status: "present" | "late" | null;
	outcome?: "applied" | "pending_review";
	reason?: string | null;
	clockOffsetMs?: number;
}): typeof attendanceEvent.$inferInsert {
	const eventId = uuid();
	const clockOffsetMs = input.clockOffsetMs ?? int(-900, 900);
	const payloadHash = sha256(
		canonicalJson({
			eventId,
			sessionId: input.sessionId,
			studentId: input.studentId,
			method: input.method,
			capturedAt: input.capturedAt.toISOString(),
			clockOffsetMs,
			grantId: input.grantId,
			actorMemberId: null,
		}),
	);
	return {
		eventId,
		organizationId: input.organizationId,
		deviceId: input.deviceId,
		sessionId: input.sessionId,
		studentId: input.studentId,
		method: input.method,
		capturedAt: input.capturedAt,
		clockOffsetMs,
		correctedAt: new Date(input.capturedAt.getTime() + clockOffsetMs),
		receivedAt: new Date(input.capturedAt.getTime() + int(1, 40) * 1000),
		payloadHash,
		grantId: input.grantId,
		outcome: input.outcome ?? "applied",
		status: input.status,
		reason: input.reason ?? null,
	};
}

async function cleanUp() {
	const orgs = await db
		.select({ id: organization.id })
		.from(organization)
		.where(inArray(organization.slug, ORG_SLUGS));
	if (orgs.length) {
		await db.delete(organization).where(
			inArray(
				organization.id,
				orgs.map((o) => o.id),
			),
		);
	}
	await db.delete(user).where(inArray(user.email, SEED_EMAILS));
	return orgs.length > 0;
}

async function main() {
	if (ENV.NODE_ENV === "production") {
		console.error("Refusing to seed: NODE_ENV is production.");
		process.exitCode = 1;
		return;
	}
	const password = ENV.DEV_SEED_PASSWORD || DEFAULT_PASSWORD;
	const replaced = await cleanUp();
	const passwordHash = await hashPassword(password);
	const now = Date.now();

	const owner = await createUser("Eleanor Hughes", "owner@northfield.test", passwordHash);
	const admin = await createUser("Marcus Bell", "admin@northfield.test", passwordHash);
	const tutor = await createUser("Priya Nair", "tutor@northfield.test", passwordHash);
	const riversideOwner = await createUser("Tom Adeyemi", "owner@riverside.test", passwordHash);

	const northfieldId = await createOrganisation(
		"Northfield Tutoring",
		"northfield-tutoring",
		new Date(now - 70 * DAY),
	);
	const riversideId = await createOrganisation(
		"Riverside Training",
		"riverside-training",
		new Date(now - 70 * DAY),
	);
	await addMember(northfieldId, owner.id, "owner");
	await addMember(northfieldId, admin.id, "admin");
	const tutorMemberId = await addMember(northfieldId, tutor.id, "tutor");
	await addMember(riversideId, riversideOwner.id, "owner");

	const deviceId = uuid();
	await db.insert(device).values({
		id: deviceId,
		organizationId: northfieldId,
		name: "Front desk laptop",
		credentialHash: sha256(`adc_${deviceId}_${randomToken(32)}`),
		platform: "windows-x64",
		softwareVersion: "0.1.0",
		models: { detector: "yunet-2023mar", recognizer: "sface-2021dec" },
		lastSeenAt: new Date(now - 40_000),
		lastSyncAt: new Date(now - 95_000),
		cameraStatus: "ready",
		cameraName: "Integrated Webcam",
		pairedBy: admin.id,
		createdAt: new Date(now - 60 * DAY),
	});
	const [grant] = await db
		.insert(deviceGrant)
		.values({
			organizationId: northfieldId,
			deviceId,
			issuedAt: new Date(now - 6 * 3600_000),
			expiresAt: new Date(now + 66 * 3600_000),
		})
		.returning({ id: deviceGrant.id });
	if (!grant) throw new Error("Device grant was not created");

	const consented = new Set([0, 2, 4, 6, 9, 11, 13, 16, 19, 21, 25, 28, 32]);
	const withdrawnAt = new Date(now - 14 * DAY);
	const northfield = await seedOrganisation({
		organizationId: northfieldId,
		groups: NORTHFIELD_GROUPS,
		studentNames: NORTHFIELD_STUDENTS,
		tutorMemberId,
		tutorGroups: [0, 3],
		device: { id: deviceId, groupIndexes: [0, 1, 2, 3], grantId: grant.id },
		consented,
		withdrawn: { index: 13, at: withdrawnAt },
		decliners: [7, 23],
		actor: tutor,
	});
	const riverside = await seedOrganisation({
		organizationId: riversideId,
		groups: RIVERSIDE_GROUPS,
		studentNames: RIVERSIDE_STUDENTS,
		consented: new Set(),
		decliners: [4],
		actor: riversideOwner,
	});

	const consentRows: (typeof consentRecord.$inferInsert)[] = [];
	for (const index of consented) {
		const s = northfield.students[index];
		if (!s) continue;
		consentRows.push({
			organizationId: northfieldId,
			studentId: s.id,
			action: "granted",
			evidence: "Signed consent form kept on file",
			recordedBy: admin.id,
			createdAt: new Date(now - 50 * DAY),
		});
		const withdrawn = index === 13;
		if (withdrawn) {
			consentRows.push({
				organizationId: northfieldId,
				studentId: s.id,
				action: "withdrawn",
				evidence: "Withdrawn by email",
				recordedBy: admin.id,
				createdAt: withdrawnAt,
			});
		}
		await db
			.update(student)
			.set({
				biometricConsent: !withdrawn,
				consentUpdatedAt: withdrawn ? withdrawnAt : new Date(now - 50 * DAY),
			})
			.where(inArray(student.id, [s.id]));
		await db.insert(studentEnrolment).values({
			organizationId: northfieldId,
			studentId: s.id,
			deviceId,
			modelId: "sface-2021dec",
			enrolledAt: new Date(now - 49 * DAY),
			removedAt: withdrawn ? new Date(withdrawnAt.getTime() + 20 * MINUTE) : null,
		});
	}
	await db.insert(consentRecord).values(consentRows);

	const pinStudents = northfield.students
		.filter((_, index) => index % 3 === 1 || index % 7 === 0)
		.slice(0, 15);
	for (const s of pinStudents) {
		const pin = seedPin();
		const [serverHash, offlineVerifier] = await Promise.all([hashSecret(pin), hashSecret(pin)]);
		await db.insert(studentPin).values({
			studentId: s.id,
			organizationId: northfieldId,
			serverHash,
			offlineVerifier,
			setBy: admin.id,
			setAt: new Date(now - 45 * DAY),
		});
	}

	const corrections = await db
		.select({
			id: attendanceRecord.id,
			sessionId: attendanceRecord.sessionId,
			status: attendanceRecord.status,
		})
		.from(attendanceRecord)
		.where(inArray(attendanceRecord.organizationId, [northfieldId]))
		.limit(4000);
	const absences = corrections.filter((r) => r.status === "absent");
	const corrected = [absences[5], absences[17], absences[29], absences[41]].filter(
		(r): r is NonNullable<typeof r> => Boolean(r),
	);
	for (const [index, record] of corrected.entries()) {
		const toStatus = index === 3 ? "present" : "excused";
		const reason = CORRECTION_REASONS[index] as string;
		const at = new Date(now - (20 - index * 4) * DAY);
		await db
			.update(attendanceRecord)
			.set({
				status: toStatus,
				source: "manual",
				manuallyOverridden: true,
				method: toStatus === "present" ? "manual" : null,
				updatedBy: admin.id,
			})
			.where(inArray(attendanceRecord.id, [record.id]));
		await db.insert(attendanceCorrection).values({
			organizationId: northfieldId,
			recordId: record.id,
			fromStatus: "absent",
			toStatus,
			reason,
			actorUserId: admin.id,
			createdAt: at,
		});
		await db.insert(auditLog).values({
			organizationId: northfieldId,
			actorType: "user",
			actorId: admin.id,
			actorName: admin.name,
			action: "attendance.corrected",
			entityType: "attendance_record",
			entityId: record.id,
			metadata: { sessionId: record.sessionId, from: "absent", to: toStatus },
			createdAt: at,
		});
	}

	const recentAbsence = absences
		.filter((r) => !corrected.includes(r))
		.find((r) => {
			const session = northfield.sessions.find((s) => s.id === r.sessionId);
			return session && session.groupIndex <= 3 && session.startsAt.getTime() > now - 10 * DAY;
		});
	let pendingReview = 0;
	if (recentAbsence) {
		const [record] = await db
			.select({ studentId: attendanceRecord.studentId })
			.from(attendanceRecord)
			.where(inArray(attendanceRecord.id, [recentAbsence.id]));
		const session = northfield.sessions.find((s) => s.id === recentAbsence.sessionId);
		if (record && session) {
			await db.insert(attendanceEvent).values(
				deviceEvent({
					organizationId: northfieldId,
					deviceId,
					grantId: grant.id,
					sessionId: session.id,
					studentId: record.studentId,
					method: "pin",
					capturedAt: new Date(session.startsAt.getTime() + 3 * 3600_000),
					clockOffsetMs: 0,
					status: null,
					outcome: "pending_review",
					reason: "outside_attendance_window",
				}),
			);
			pendingReview = 1;
		}
	}

	const activeSession = await seedActiveSession({
		organizationId: northfieldId,
		groupId: northfield.groupIds[0] as string,
		students: northfield.students.filter((s) => s.groups.includes(0)),
		deviceId,
		grantId: grant.id,
		consented: new Set([...consented].filter((i) => i !== 13).map((i) => northfield.students[i]?.id)),
		createdBy: tutor.id,
	});

	await db.insert(invitation).values({
		id: uuid(),
		organizationId: northfieldId,
		email: "new.tutor@northfield.test",
		role: "tutor",
		status: "pending",
		expiresAt: new Date(now + 5 * DAY),
		createdAt: new Date(now - 2 * DAY),
		inviterId: admin.id,
	});

	const auditRows: Omit<typeof auditLog.$inferInsert, "organizationId">[] = [
		{
			actorType: "user",
			actorId: owner.id,
			actorName: owner.name,
			action: "settings.updated",
			entityType: "organisation",
			entityId: northfieldId,
			metadata: { changed: ["biometricEnabled"] },
			createdAt: new Date(now - 65 * DAY),
		},
		{
			actorType: "device",
			actorId: deviceId,
			actorName: "Front desk laptop",
			action: "device.paired",
			entityType: "device",
			entityId: deviceId,
			metadata: { platform: "windows-x64", softwareVersion: "0.1.0" },
			createdAt: new Date(now - 60 * DAY),
		},
		...northfield.groupIds.map((groupId, index) => ({
			actorType: "user" as const,
			actorId: admin.id,
			actorName: admin.name,
			action: "schedule.created",
			entityType: "group",
			entityId: groupId,
			metadata: { weekdays: NORTHFIELD_GROUPS[index]?.weekdays.length ?? 0 },
			createdAt: new Date(now - 63 * DAY),
		})),
		{
			actorType: "user",
			actorId: admin.id,
			actorName: admin.name,
			action: "consent.withdrawn",
			entityType: "student",
			entityId: northfield.students[13]?.id ?? null,
			createdAt: withdrawnAt,
		},
		{
			actorType: "user",
			actorId: admin.id,
			actorName: admin.name,
			action: "member.invited",
			entityType: "member",
			metadata: { role: "tutor" },
			createdAt: new Date(now - 2 * DAY),
		},
	];
	await db.insert(auditLog).values(auditRows.map((row) => ({ ...row, organizationId: northfieldId })));
	await db.insert(auditLog).values({
		organizationId: riversideId,
		actorType: "user",
		actorId: riversideOwner.id,
		actorName: riversideOwner.name,
		action: "settings.updated",
		entityType: "organisation",
		entityId: riversideId,
		metadata: { changed: ["timezone"] },
		createdAt: new Date(now - 68 * DAY),
	});

	if (pendingReview) {
		await db.insert(notification).values(
			[owner, admin].map((recipient) => ({
				organizationId: northfieldId,
				userId: recipient.id,
				kind: "review_queue" as const,
				title: "1 check-in from Front desk laptop needs review",
				body: "Some check-ins could not be applied automatically.",
				href: "/app/attendance/review",
				createdAt: new Date(now - 3 * DAY),
			})),
		);
	}

	const lines = [
		replaced ? "Replaced the existing demo organisations." : "Created the demo organisations.",
		"",
		"Northfield Tutoring (Europe/London)",
		`  ${northfield.students.length} students, ${NORTHFIELD_GROUPS.length} groups, ${northfield.sessions.length} past sessions, ${northfield.records} attendance records, ${northfield.events} device events`,
		`  Active session now: ${activeSession ? "yes" : "no (outside teaching hours)"}; pending review: ${pendingReview}`,
		"Riverside Training (Europe/London)",
		`  ${riverside.students.length} students, ${RIVERSIDE_GROUPS.length} groups, ${riverside.sessions.length} past sessions, ${riverside.records} attendance records`,
		"",
		"Sign in with any of these accounts:",
		"  owner@northfield.test   Owner",
		"  admin@northfield.test   Administrator",
		"  tutor@northfield.test   Tutor (GCSE Maths, Year 9 Science)",
		"  owner@riverside.test    Owner of the separate Riverside organisation",
		password === DEFAULT_PASSWORD
			? "Password: the DEV_SEED_PASSWORD default in apps/web/.env.schema (varlock masks it in this output)."
			: "Password: the DEV_SEED_PASSWORD value from your environment.",
	];
	console.log(lines.join("\n"));
}

async function seedActiveSession(input: {
	organizationId: string;
	groupId: string;
	students: SeededStudent[];
	deviceId: string;
	grantId: string;
	consented: Set<string | undefined>;
	createdBy: string;
}) {
	const now = new Date();
	const hour = Number(
		new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", hourCycle: "h23" }).format(now),
	);
	if (hour < 7 || hour >= 21) return null;
	const startsAt = new Date(Math.floor((now.getTime() - 20 * MINUTE) / (5 * MINUTE)) * 5 * MINUTE);
	const endsAt = new Date(startsAt.getTime() + 90 * MINUTE);
	const [session] = await db
		.insert(classSession)
		.values({
			organizationId: input.organizationId,
			groupId: input.groupId,
			title: "GCSE Maths drop-in revision",
			startsAt,
			endsAt,
			status: "active",
			lateThresholdMinutes: POLICY.late,
			deviceId: input.deviceId,
			startedAt: startsAt,
			createdBy: input.createdBy,
			...windowFor(startsAt, endsAt),
		})
		.returning({ id: classSession.id });
	if (!session) return null;
	await db.insert(sessionAttendee).values(
		input.students.map((s) => ({
			organizationId: input.organizationId,
			sessionId: session.id,
			studentId: s.id,
			source: "group" as const,
		})),
	);
	const checkedIn = input.students.filter((_, index) => index % 2 === 0);
	const events: (typeof attendanceEvent.$inferInsert)[] = [];
	for (const [index, s] of checkedIn.entries()) {
		const capturedAt = new Date(
			Math.min(startsAt.getTime() - 12 * MINUTE + index * 3 * MINUTE, now.getTime() - MINUTE),
		);
		const status = classifyCheckIn(capturedAt, startsAt, POLICY.late);
		const method = input.consented.has(s.id) ? "face" : "pin";
		await db.insert(attendanceRecord).values({
			organizationId: input.organizationId,
			sessionId: session.id,
			studentId: s.id,
			status,
			method,
			checkedInAt: capturedAt,
			source: "device",
			deviceId: input.deviceId,
		});
		events.push(
			deviceEvent({
				organizationId: input.organizationId,
				deviceId: input.deviceId,
				grantId: input.grantId,
				sessionId: session.id,
				studentId: s.id,
				method,
				capturedAt,
				status,
			}),
		);
	}
	if (events.length) await db.insert(attendanceEvent).values(events);
	return session.id;
}

main()
	.catch((error: unknown) => {
		console.error("Seeding failed:", error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await db.$client.end();
	});
