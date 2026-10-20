import { ok, type Params, parseBody, route } from "@/server/http";
import { requirePlatformAdmin } from "@/server/platform";
import { suspendOrganisation, suspendSchema } from "@/server/services/platform-admin";

export const POST = route(async (request, ctx: Params<"id">) => {
	const actor = await requirePlatformAdmin();
	const { id } = await ctx.params;
	const { reason } = await parseBody(request, suspendSchema);
	await suspendOrganisation(actor, id, reason);
	return ok({ suspended: true });
});
