import { requireMember } from "@/server/context";
import { ok, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { sendTestEmail } from "@/server/services/mail-settings";

export const POST = route(async () => {
	const member = await requireMember("settings.manage");
	await rateLimit(`mail-test:${member.organizationId}`, 10, 600);
	return ok(await sendTestEmail(member));
});
