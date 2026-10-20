import { cookies, headers } from "next/headers";
import { z } from "zod";

import { AppError, ok, parseBody, route } from "@/server/http";
import { ADMIN_CHECK_COOKIE, issueAdminCheck, platformAudit, requirePlatformAdmin } from "@/server/platform";
import { rateLimit } from "@/server/rate-limit";
import { auth } from "@/services";

const checkSchema = z.object({ password: z.string().min(1).max(256) });

/** The second password check before the admin console opens. */
export const POST = route(async (request) => {
	const actor = await requirePlatformAdmin({ fresh: false });
	await rateLimit(`admin-check:${actor.userId}`, 5, 15 * 60);
	const { password } = await parseBody(request, checkSchema);
	try {
		await auth.api.verifyPassword({ body: { password }, headers: await headers() });
	} catch {
		throw new AppError("forbidden", "That password isn't right.");
	}
	const check = issueAdminCheck(actor.sessionId);
	(await cookies()).set(ADMIN_CHECK_COOKIE, check.value, {
		httpOnly: true,
		sameSite: "strict",
		secure: process.env.NODE_ENV === "production",
		path: "/",
		expires: check.expiresAt,
	});
	await platformAudit(actor, { action: "console.opened", targetType: "console" });
	return ok({ expiresAt: check.expiresAt.toISOString() });
});

/** Ends the admin check early. */
export const DELETE = route(async () => {
	await requirePlatformAdmin({ fresh: false });
	(await cookies()).delete(ADMIN_CHECK_COOKIE);
	return ok({ closed: true });
});
