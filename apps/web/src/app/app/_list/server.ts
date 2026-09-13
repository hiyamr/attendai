import { notFound } from "next/navigation";

import { AppError } from "@/server/http";

/** Turns a service's not-found or out-of-scope error into the route's 404 page. */
export async function loadOr404<T>(promise: Promise<T>): Promise<T> {
	try {
		return await promise;
	} catch (error) {
		if (error instanceof AppError && (error.code === "not_found" || error.code === "forbidden")) notFound();
		throw error;
	}
}
