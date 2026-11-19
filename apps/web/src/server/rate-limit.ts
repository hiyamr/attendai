import { apiRateLimit } from "@attendai/db/schema";
import { lt, sql } from "drizzle-orm";

import { db } from "@/services";

import { AppError } from "./http";

/**
 * Fixed-window limiter persisted in Postgres so limits survive restarts.
 * Suitable for a single deployment; replace with a shared store when scaling out.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<void> {
	// Every window is under a day, so older rows are dead. Clearing now and then keeps the table small.
	if (Math.random() < 0.01) {
		await db.delete(apiRateLimit).where(lt(apiRateLimit.windowStart, new Date(Date.now() - 86_400_000)));
	}
	const [row] = await db
		.insert(apiRateLimit)
		.values({ key, windowStart: new Date(), count: 1 })
		.onConflictDoUpdate({
			target: apiRateLimit.key,
			set: {
				count: sql`case when ${apiRateLimit.windowStart} < now() - make_interval(secs => ${windowSeconds}) then 1 else ${apiRateLimit.count} + 1 end`,
				windowStart: sql`case when ${apiRateLimit.windowStart} < now() - make_interval(secs => ${windowSeconds}) then now() else ${apiRateLimit.windowStart} end`,
			},
		})
		.returning({ count: apiRateLimit.count, windowStart: apiRateLimit.windowStart });
	if (row && row.count > max) {
		const retryAfter = Math.max(
			1,
			Math.ceil((row.windowStart.getTime() + windowSeconds * 1000 - Date.now()) / 1000),
		);
		throw new AppError("rate_limited", "Too many requests. Please wait and try again.", undefined, {
			"Retry-After": String(retryAfter),
		});
	}
}

/**
 * The caller's address as seen by our reverse proxy, which appends it as the last X-Forwarded-For
 * entry. Earlier entries come from the client and can be anything, so they're ignored.
 * shortcut: assumes exactly one trusted proxy in front of the app, read the right hop if there are more.
 */
export function clientAddress(request: Request): string {
	const forwarded = request.headers.get("x-forwarded-for");
	return forwarded?.split(",").at(-1)?.trim() || request.headers.get("x-real-ip") || "local";
}
