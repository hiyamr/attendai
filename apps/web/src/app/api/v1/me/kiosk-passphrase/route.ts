import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { setKioskPin } from "@/server/services/devices";

const pinSchema = z.object({ pin: z.string().min(1).max(16) });

export const PUT = route(async (request) => {
	const member = await requireMember();
	await rateLimit(`kiosk-pin:${member.userId}`, 10, 15 * 60);
	const { pin } = await parseBody(request, pinSchema);
	await setKioskPin(member, pin);
	return ok({ hasPin: true });
});

export const DELETE = route(async () => {
	const member = await requireMember();
	await setKioskPin(member, null);
	return ok({ hasPin: false });
});
