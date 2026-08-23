import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { runRetention } from "@/server/services/retention";

export const POST = route(async () => {
	const member = await requireMember("retention.manage");
	return ok(await runRetention(member));
});
