import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { reviewQueue } from "@/server/services/attendance";

export const GET = route(async () => {
	const member = await requireMember("attendance.review");
	return ok(await reviewQueue(member));
});
