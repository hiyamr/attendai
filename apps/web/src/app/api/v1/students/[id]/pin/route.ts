import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, type Params, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { clearPin, setPin } from "@/server/services/students";

const pinSchema = z.object({ pin: z.string().min(1).max(16) });

export const PUT = route(async (request, ctx: Params<"id">) => {
	const member = await requireMember("students.pin");
	await rateLimit(`student-pin:${member.userId}`, 30, 15 * 60);
	const { id } = await ctx.params;
	const { pin } = await parseBody(request, pinSchema);
	await setPin(member, id, pin);
	return ok({ hasPin: true });
});

export const DELETE = route(async (_request, ctx: Params<"id">) => {
	const member = await requireMember("students.pin");
	const { id } = await ctx.params;
	await clearPin(member, id);
	return ok({ hasPin: false });
});
