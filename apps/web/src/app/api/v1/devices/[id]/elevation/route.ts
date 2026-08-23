import { ELEVATION_SCOPES } from "@attendai/shared/permissions";
import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { issueElevation } from "@/server/services/devices";

const elevationSchema = z.object({ scope: z.enum(ELEVATION_SCOPES) });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember();
	await rateLimit(`elevation:${member.userId}`, 30, 5 * 60);
	const { id } = await ctx.params;
	const { scope } = await parseBody(request, elevationSchema);
	const grant = await issueElevation(member, id, scope);
	return ok({ grant }, { headers: { "Cache-Control": "no-store" } });
});
