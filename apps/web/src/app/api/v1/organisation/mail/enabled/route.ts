import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { getMailSettings, setMailEnabled } from "@/server/services/mail-settings";

const schema = z.object({ enabled: z.boolean() });

export const PUT = route(async (request) => {
	const member = await requireMember("settings.manage");
	const { enabled } = await parseBody(request, schema);
	await setMailEnabled(member, enabled);
	return ok(await getMailSettings(member));
});
