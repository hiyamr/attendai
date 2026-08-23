import { requireMember } from "@/server/context";
import { ok, parseQuery, route } from "@/server/http";
import { report, reportSchema } from "@/server/services/analytics";

export const GET = route(async (request) => {
	const member = await requireMember("reports.read");
	return ok(await report(member, parseQuery(request, reportSchema)));
});
