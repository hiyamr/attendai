import { ok, type Params, route } from "@/server/http";
import { requirePlatformAdmin } from "@/server/platform";
import { signOutEverywhere } from "@/server/services/platform-admin";

export const POST = route(async (_request, ctx: Params<"id" | "userId">) => {
	const actor = await requirePlatformAdmin();
	const { id, userId } = await ctx.params;
	return ok({ sessions: await signOutEverywhere(actor, id, userId) });
});
