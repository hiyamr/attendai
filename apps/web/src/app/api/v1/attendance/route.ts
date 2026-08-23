import { requireMember } from "@/server/context";
import { ok, parseQuery, route } from "@/server/http";
import { attendanceHistory, historySchema } from "@/server/services/attendance";

export const GET = route(async (request) => {
	const member = await requireMember("sessions.read");
	return ok(await attendanceHistory(member, parseQuery(request, historySchema)));
});
