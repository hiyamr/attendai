import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { createSchedule, scheduleSchema } from "@/server/services/sessions";

export const POST = route(async (request) => {
	const member = await requireMember("sessions.write");
	const input = await parseBody(request, scheduleSchema);
	return ok(await createSchedule(member, input), { status: 201 });
});
