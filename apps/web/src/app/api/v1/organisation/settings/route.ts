import { ENV } from "@/env.server";
import { requireMember } from "@/server/context";
import { emailDelivery } from "@/server/email";
import { ok, parseBody, route } from "@/server/http";
import { getSettings, settingsUpdateSchema, updateSettings } from "@/server/services/organisation";

export const GET = route(async () => {
	const member = await requireMember();
	const settings = await getSettings(member.organizationId);
	return ok({ ...settings, emailDelivery: emailDelivery(ENV) });
});

export const PATCH = route(async (request) => {
	const member = await requireMember("settings.manage");
	const input = await parseBody(request, settingsUpdateSchema);
	return ok(await updateSettings(member, input));
});
