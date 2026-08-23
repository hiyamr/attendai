import { requireMember } from "@/server/context";
import { csvResponse, route } from "@/server/http";
import { exportStudentsCsv } from "@/server/services/students";

export const GET = route(async (request) => {
	const member = await requireMember("students.export");
	const includeArchived = new URL(request.url).searchParams.get("includeArchived") === "true";
	const stamp = new Date().toISOString().slice(0, 10);
	return csvResponse(`students-${stamp}.csv`, await exportStudentsCsv(member, includeArchived));
});
