import { requireMember } from "@/server/context";
import { ok, type Params, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { createRecoveryCode } from "@/server/services/devices";

export const POST = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("devices.manage");
	await rateLimit(`recovery-code:${member.userId}`, 10, 15 * 60);
	const { id } = await ctx.params;
	return ok(await createRecoveryCode(member, id), { status: 201 });
});
