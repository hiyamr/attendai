import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { recordHistory } from "@/server/services/attendance";

export const GET = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.read");
	const { id } = await ctx.params;
	return ok(await recordHistory(member, id));
});
