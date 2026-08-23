import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { groupOptions } from "@/server/services/groups";

export const GET = route(async () => {
	const member = await requireMember("groups.read");
	return ok(await groupOptions(member));
});
