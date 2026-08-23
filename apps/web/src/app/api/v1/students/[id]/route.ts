import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { getStudent, studentUpdateSchema, updateStudent } from "@/server/services/students";

export const GET = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("students.read");
	const { id } = await ctx.params;
	return ok(await getStudent(member, id));
});

export const PATCH = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("students.write");
	const { id } = await ctx.params;
	const input = await parseBody(request, studentUpdateSchema);
	return ok(await updateStudent(member, id, input));
});
