import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { setArchived } from "@/server/services/students";

const archiveSchema = z.object({ archived: z.boolean() });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("students.archive");
	const { id } = await ctx.params;
	const { archived } = await parseBody(request, archiveSchema);
	await setArchived(member, id, archived);
	return ok({ archived });
});
