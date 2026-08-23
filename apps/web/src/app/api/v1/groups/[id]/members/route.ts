import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { addGroupMembers } from "@/server/services/groups";

const membersSchema = z.object({ studentIds: z.array(z.string().min(1)).min(1).max(500) });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("students.write");
	const { id } = await ctx.params;
	const { studentIds } = await parseBody(request, membersSchema);
	return ok(await addGroupMembers(member, id, studentIds));
});
