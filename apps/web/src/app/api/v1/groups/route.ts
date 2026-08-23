import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { createGroup, groupInputSchema, listGroups } from "@/server/services/groups";

export const GET = route(async (request) => {
	const member = await requireMember("groups.read");
	const archived = new URL(request.url).searchParams.get("archived") === "true";
	return ok(await listGroups(member, { archived }));
});

export const POST = route(async (request) => {
	const member = await requireMember("groups.write");
	const input = await parseBody(request, groupInputSchema);
	return ok(await createGroup(member, input), { status: 201 });
});
