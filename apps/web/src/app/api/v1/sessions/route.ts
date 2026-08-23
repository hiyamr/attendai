import { requireMember } from "@/server/context";
import { ok, parseBody, parseQuery, route } from "@/server/http";
import {
	createOneTimeSession,
	listSessions,
	oneTimeSessionSchema,
	sessionListSchema,
} from "@/server/services/sessions";

export const GET = route(async (request) => {
	const member = await requireMember("sessions.read");
	return ok(await listSessions(member, parseQuery(request, sessionListSchema)));
});

export const POST = route(async (request) => {
	const member = await requireMember("sessions.write");
	const input = await parseBody(request, oneTimeSessionSchema);
	return ok(await createOneTimeSession(member, input), { status: 201 });
});
