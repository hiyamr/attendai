import { requireUser } from "@/server/context";
import { ok, route } from "@/server/http";
import { listMemberships } from "@/server/services/organisation";

export const GET = route(async () => {
	const user = await requireUser();
	return ok(await listMemberships(user.id));
});
