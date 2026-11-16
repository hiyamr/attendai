import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { sendTestEmail, testEmailSchema } from "@/server/services/mail-settings";

export const POST = route(async (request) => {
	const member = await requireMember("settings.manage");
	await rateLimit(`mail-test:${member.organizationId}`, 10, 600);
	const { to } = await parseBody(request, testEmailSchema);
	return ok(await sendTestEmail(member, to));
});
