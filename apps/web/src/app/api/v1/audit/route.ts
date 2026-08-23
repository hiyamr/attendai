import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseQuery, route } from "@/server/http";
import { listAudit } from "@/server/services/organisation";

const auditQuerySchema = z.object({
	before: z.iso.datetime({ offset: true }).optional(),
	entityType: z.string().trim().max(40).optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const GET = route(async (request) => {
	const member = await requireMember("audit.read");
	const query = parseQuery(request, auditQuerySchema);
	return ok(
		await listAudit(member, {
			limit: query.limit,
			before: query.before ? new Date(query.before) : undefined,
			entityType: query.entityType || undefined,
		}),
	);
});
