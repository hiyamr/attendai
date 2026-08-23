import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { markNotificationsRead } from "@/server/services/notifications";

const readSchema = z.object({ ids: z.array(z.string().min(1)).max(200).optional() });

export const POST = route(async (request) => {
	const member = await requireMember();
	const { ids } = await parseBody(request, readSchema);
	await markNotificationsRead(member, ids);
	return ok({ read: true });
});
