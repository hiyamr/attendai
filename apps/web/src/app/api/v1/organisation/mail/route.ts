import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { getMailSettings, mailSettingsSchema, updateMailSettings } from "@/server/services/mail-settings";

export const GET = route(async () => {
	const member = await requireMember("settings.manage");
	return ok(await getMailSettings(member));
});

export const PUT = route(async (request) => {
	const member = await requireMember("settings.manage");
	const input = await parseBody(request, mailSettingsSchema);
	await updateMailSettings(member, input);
	return ok(await getMailSettings(member));
});
