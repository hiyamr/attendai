import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { setGroupArchived } from "@/server/services/groups";

const archiveSchema = z.object({ archived: z.boolean() });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("groups.write");
	const { id } = await ctx.params;
	const { archived } = await parseBody(request, archiveSchema);
	await setGroupArchived(member, id, archived);
	return ok({ archived });
});
