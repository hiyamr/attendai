import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { removeGroupMember } from "@/server/services/groups";

export const DELETE = route(async (_request, ctx: Params<"id" | "studentId">) => {
	const member = await requireMember("students.write");
	const { id, studentId } = await ctx.params;
	await removeGroupMember(member, id, studentId);
	return ok({ removed: true });
});
