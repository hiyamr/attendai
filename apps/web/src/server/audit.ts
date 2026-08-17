import type { Executor } from "@attendai/db";
import { auditLog } from "@attendai/db/schema";

import type { MemberContext } from "./context";

export type AuditEntry = {
	action: string;
	entityType: string;
	entityId?: string | null;
	metadata?: Record<string, unknown>;
};

/** Audit metadata must never contain biometric data, PINs, tokens or free-text personal details. */
export async function audit(executor: Executor, actor: MemberContext, entry: AuditEntry): Promise<void> {
	await executor.insert(auditLog).values({
		organizationId: actor.organizationId,
		actorType: "user",
		actorId: actor.userId,
		actorName: actor.userName,
		action: entry.action,
		entityType: entry.entityType,
		entityId: entry.entityId ?? null,
		metadata: entry.metadata ?? {},
	});
}

export async function auditDevice(
	executor: Executor,
	organizationId: string,
	device: { id: string; name: string },
	entry: AuditEntry,
): Promise<void> {
	await executor.insert(auditLog).values({
		organizationId,
		actorType: "device",
		actorId: device.id,
		actorName: device.name,
		action: entry.action,
		entityType: entry.entityType,
		entityId: entry.entityId ?? null,
		metadata: entry.metadata ?? {},
	});
}
