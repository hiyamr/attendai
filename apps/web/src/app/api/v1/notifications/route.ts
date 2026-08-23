import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { listNotifications } from "@/server/services/notifications";

export const GET = route(async () => {
	const member = await requireMember();
	return ok(await listNotifications(member));
});
