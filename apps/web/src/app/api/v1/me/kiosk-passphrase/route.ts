import { PASSPHRASE_MAX_LENGTH } from "@attendai/shared/pin";
import { z } from "zod";

import { requireMember } from "@/server/context";
import { ok, parseBody, route } from "@/server/http";
import { rateLimit } from "@/server/rate-limit";
import { getKioskAccess, setKioskPassphrase } from "@/server/services/devices";

const passphraseSchema = z.object({ passphrase: z.string().min(1).max(PASSPHRASE_MAX_LENGTH) });

export const PUT = route(async (request) => {
	const member = await requireMember();
	await rateLimit(`kiosk-passphrase:${member.userId}`, 10, 15 * 60);
	const { passphrase } = await parseBody(request, passphraseSchema);
	const result = await setKioskPassphrase(member, passphrase);
	return ok({ hasPassphrase: true, staffCode: result?.staffCode ?? null });
});

export const GET = route(async () => {
	const member = await requireMember();
	return ok(await getKioskAccess(member));
});

export const DELETE = route(async () => {
	const member = await requireMember();
	await setKioskPassphrase(member, null);
	return ok({ hasPassphrase: false });
});
