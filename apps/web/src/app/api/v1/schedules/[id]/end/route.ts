import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { endSchedule } from "@/server/services/sessions";

export const POST = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.write");
	const { id } = await ctx.params;
	await endSchedule(member, id);
	return ok({ active: false });
});
