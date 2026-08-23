import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { dashboard } from "@/server/services/analytics";

export const GET = route(async () => {
	const member = await requireMember();
	return ok(await dashboard(member));
});
