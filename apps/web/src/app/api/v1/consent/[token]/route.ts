import { sha256 } from "@/server/crypto";
import { ok, type Params, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { consentResponseSchema, respondToConsentLink } from "@/server/services/consent";

/** Public: the student answers on their own consent link. No sign-in, so the link itself is the key. */
export const POST = route(async (request, ctx: Params<"token">) => {
	const { token } = await ctx.params;
	await rateLimit(`consent-answer:${sha256(token)}`, 10, 15 * 60);
	const input = await parseBody(request, consentResponseSchema);
	return ok(await respondToConsentLink(token, input), { headers: { "Cache-Control": "no-store" } });
});
