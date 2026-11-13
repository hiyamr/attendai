import { randomInt } from "node:crypto";

import { member, memberStaffId } from "@attendai/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/services";

/**
 * Every member has a staff ID: six digits, unique within the organisation, assigned the first
 * time it's needed and never changed. Staff type it at the kiosk with their passphrase.
 */

async function assign(organizationId: string, memberId: string): Promise<string> {
	for (let attempt = 0; attempt < 30; attempt++) {
		const staffId = String(randomInt(100000, 1000000));
		const [row] = await db
			.insert(memberStaffId)
			.values({ memberId, organizationId, staffId })
			.onConflictDoNothing()
			.returning({ staffId: memberStaffId.staffId });
		if (row) return row.staffId;
		// Either the member got one meanwhile, or the number is taken: check which.
		const [existing] = await db
			.select({ staffId: memberStaffId.staffId })
			.from(memberStaffId)
			.where(eq(memberStaffId.memberId, memberId));
		if (existing) return existing.staffId;
	}
	throw new Error("Could not find a free staff ID");
}

/** Gives a staff ID to every member of the organisation who doesn't have one yet. */
export async function ensureStaffIds(organizationId: string) {
	const missing = await db
		.select({ memberId: member.id })
		.from(member)
		.leftJoin(memberStaffId, eq(memberStaffId.memberId, member.id))
		.where(and(eq(member.organizationId, organizationId), isNull(memberStaffId.memberId)));
	for (const row of missing) await assign(organizationId, row.memberId);
}

export async function staffIdFor(organizationId: string, memberId: string): Promise<string> {
	const [existing] = await db
		.select({ staffId: memberStaffId.staffId })
		.from(memberStaffId)
		.where(eq(memberStaffId.memberId, memberId));
	return existing?.staffId ?? assign(organizationId, memberId);
}
