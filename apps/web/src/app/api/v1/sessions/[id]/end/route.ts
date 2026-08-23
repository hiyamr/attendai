import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { endSession } from "@/server/services/sessions";

export const POST = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.run");
	const { id } = await ctx.params;
	await endSession(member, id);
	return ok({ status: "completed" });
});
