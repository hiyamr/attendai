import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { setDeviceSharing } from "@/server/services/face-sharing";

const schema = z.object({ approved: z.boolean() });

export const PUT = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("devices.manage");
	const { id } = await ctx.params;
	const { approved } = await parseBody(request, schema);
	await setDeviceSharing(member, id, approved);
	return ok({ approved });
});
