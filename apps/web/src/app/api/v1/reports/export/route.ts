import { requireMember } from "@/server/context";
import { csvResponse, parseQuery, route } from "@/server/http";
import { reportCsv, reportSchema } from "@/server/services/analytics";

export const GET = route(async (request) => {
	const member = await requireMember("reports.read");
	const query = parseQuery(request, reportSchema);
	const stamp = new Date().toISOString().slice(0, 10);
	return csvResponse(`attendance-report-${stamp}.csv`, await reportCsv(member, query));
});
