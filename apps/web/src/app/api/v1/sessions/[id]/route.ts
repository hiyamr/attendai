import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { getSessionDetail, sessionUpdateSchema, updateSession } from "@/server/services/sessions";

export const GET = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.read");
	const { id } = await ctx.params;
	return ok(await getSessionDetail(member, id));
});

export const PATCH = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.write");
	const { id } = await ctx.params;
	const input = await parseBody(request, sessionUpdateSchema);
	return ok(await updateSession(member, id, input));
});
