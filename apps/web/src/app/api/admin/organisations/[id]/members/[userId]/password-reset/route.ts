import { ok, type Params, route } from "@/server/http";
import { requirePlatformAdmin } from "@/server/platform";
import { rateLimit } from "@/server/rate-limit";
import { sendPasswordReset } from "@/server/services/platform-admin";

export const POST = route(async (_request, ctx: Params<"id" | "userId">) => {
	const actor = await requirePlatformAdmin();
	const { id, userId } = await ctx.params;
	await rateLimit(`admin-reset:${userId}`, 3, 60 * 60);
	await sendPasswordReset(actor, id, userId);
	return ok({ sent: true });
});
