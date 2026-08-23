import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { resolveReview, reviewSchema } from "@/server/services/attendance";

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("attendance.review");
	const { id } = await ctx.params;
	const input = await parseBody(request, reviewSchema);
	return ok(await resolveReview(member, id, input));
});
