import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { getGroup, groupUpdateSchema, updateGroup } from "@/server/services/groups";

export const GET = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("groups.read");
	const { id } = await ctx.params;
	return ok(await getGroup(member, id));
});

export const PATCH = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("groups.write");
	const { id } = await ctx.params;
	const input = await parseBody(request, groupUpdateSchema);
	return ok(await updateGroup(member, id, input));
});
