import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { addAttendees } from "@/server/services/sessions";

const attendeesSchema = z.object({ studentIds: z.array(z.string().min(1)).min(1).max(500) });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("sessions.write");
	const { id } = await ctx.params;
	const { studentIds } = await parseBody(request, attendeesSchema);
	await addAttendees(member, id, studentIds);
	return ok({ added: studentIds.length });
});
