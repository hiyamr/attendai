import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { brandingSchema, getBranding, updateBranding } from "@/server/services/branding";

export const GET = route(async () => {
	const member = await requireMember();
	return ok(await getBranding(member.organizationId));
});

export const PATCH = route(async (request) => {
	const member = await requireMember("settings.manage");
	const input = await parseBody(request, brandingSchema);
	return ok(await updateBranding(member, input));
});
