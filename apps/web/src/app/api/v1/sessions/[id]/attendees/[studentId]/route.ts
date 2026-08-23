import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { removeAttendee } from "@/server/services/sessions";

export const DELETE = route(async (_request, ctx: Params<"id" | "studentId">) => {
	const member = await requireMember("sessions.write");
	const { id, studentId } = await ctx.params;
	await removeAttendee(member, id, studentId);
	return ok({ removed: true });
});
