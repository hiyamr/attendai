import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { createConsentLink } from "@/server/services/consent";

const linkSchema = z.object({ email: z.boolean().optional() });

export const POST = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("consent.manage");
	await rateLimit(`consent-link:${member.userId}`, 30, 15 * 60);
	const { id } = await ctx.params;
	const { email } = await parseBody(request, linkSchema);
	const link = await createConsentLink(member, id, { email });
	return ok(
		{ ...link, expiresAt: link.expiresAt.toISOString() },
		{ headers: { "Cache-Control": "no-store" } },
	);
});
