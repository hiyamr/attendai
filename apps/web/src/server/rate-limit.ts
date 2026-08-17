import { apiRateLimit } from "@attendai/db/schema";
import { sql } from "drizzle-orm";

import { db } from "@/services";

import { AppError } from "./http";

/**
 * Fixed-window limiter persisted in Postgres so limits survive restarts.
 * Suitable for a single deployment; replace with a shared store when scaling out.
 */
export async function rateLimit(key: string, max: number, windowSeconds: number): Promise<void> {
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

export function clientAddress(request: Request): string {
	const forwarded = request.headers.get("x-forwarded-for");
	return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}
