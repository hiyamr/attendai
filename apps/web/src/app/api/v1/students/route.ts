import { requireMember } from "@/server/context";
import { ok, parseBody, parseQuery, route } from "@/server/http";
import {
	createStudent,
	listStudents,
	studentInputSchema,
	studentListSchema,
} from "@/server/services/students";

export const GET = route(async (request) => {
	const member = await requireMember("students.read");
	return ok(await listStudents(member, parseQuery(request, studentListSchema)));
});

export const POST = route(async (request) => {
	const member = await requireMember("students.write");
	const input = await parseBody(request, studentInputSchema);
	return ok(await createStudent(member, input), { status: 201 });
});
