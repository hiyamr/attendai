import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { cancelSession } from "@/server/services/sessions";

const cancelSchema = z.object({ reason: z.string().trim().max(500).default("") });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.write");
	const { id } = await ctx.params;
	const { reason } = await parseBody(request, cancelSchema);
	await cancelSession(member, id, reason);
	return ok({ status: "cancelled" });
});
