import { requireMember } from "@/server/context";
import { csvResponse, parseQuery, route } from "@/server/http";
import { attendanceCsv, historySchema } from "@/server/services/attendance";
import { getSettings } from "@/server/services/organisation";

export const GET = route(async (request) => {
	const member = await requireMember("reports.read");
	const query = parseQuery(request, historySchema);
	const settings = await getSettings(member.organizationId);
	const stamp = new Date().toISOString().slice(0, 10);
	return csvResponse(`attendance-${stamp}.csv`, await attendanceCsv(member, query, settings.timezone));
});
