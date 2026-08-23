import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { markAttendance, markSchema } from "@/server/services/attendance";

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("attendance.correct");
	const { id } = await ctx.params;
	const input = await parseBody(request, markSchema);
	return ok(await markAttendance(member, id, input));
});
