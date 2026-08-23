import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { listInvitations } from "@/server/services/organisation";

export const GET = route(async () => {
	const member = await requireMember();
	return ok(await listInvitations(member));
});
