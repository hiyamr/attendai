import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { consentSchema, recordConsent } from "@/server/services/students";

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("consent.manage");
	const { id } = await ctx.params;
	const input = await parseBody(request, consentSchema);
	await recordConsent(member, id, input);
	return ok({ biometricConsent: input.action === "granted" });
});
