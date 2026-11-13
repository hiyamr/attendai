import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { deliveryFor } from "@/server/services/mail-settings";
import { getSettings, settingsUpdateSchema, updateSettings } from "@/server/services/organisation";

export const GET = route(async () => {
	const member = await requireMember();
	const settings = await getSettings(member.organizationId);
	return ok({ ...settings, emailDelivery: await deliveryFor(member.organizationId) });
});

export const PATCH = route(async (request) => {
	const member = await requireMember("settings.manage");
	const input = await parseBody(request, settingsUpdateSchema);
	return ok(await updateSettings(member, input));
});
