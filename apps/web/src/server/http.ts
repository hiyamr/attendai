import type { ErrorCode } from "@attendai/shared/contracts/api";
import { NextResponse } from "next/server";
import { ZodError, type z } from "zod";

const STATUS: Record<ErrorCode, number> = {
	bad_request: 400,
	validation_failed: 422,
	unauthorized: 401,
	forbidden: 403,
	not_found: 404,
	conflict: 409,
	rate_limited: 429,
	no_active_organisation: 409,
	device_revoked: 401,
	organisation_suspended: 403,
	invalid_code: 400,
	internal_error: 500,
};

export class AppError extends Error {
	constructor(
		readonly code: ErrorCode,
		message: string,
		readonly details?: unknown,
		readonly headers?: Record<string, string>,
	) {
		super(message);
	}

	get status(): number {
		return STATUS[this.code];
	}
}

export const notFound = (what = "Resource") => new AppError("not_found", `${what} not found.`);
export const forbidden = (message = "You do not have permission to do that.") =>
	new AppError("forbidden", message);
export const conflict = (message: string) => new AppError("conflict", message);
export const badRequest = (message: string, details?: unknown) =>
	new AppError("bad_request", message, details);

export function ok<T>(data: T, init?: ResponseInit): NextResponse {
	return NextResponse.json({ data }, init);
}

export function errorResponse(error: unknown): NextResponse {
	if (error instanceof AppError) {
		return NextResponse.json(
			{ error: { code: error.code, message: error.message, details: error.details } },
			{ status: error.status, headers: error.headers },
		);
	}
	if (error instanceof ZodError) {
		return NextResponse.json(
			{
				error: {
					code: "validation_failed",
					message: "Some fields need attention.",
					details: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
				},
			},
			{ status: 422 },
		);
	}
	console.error("Unhandled API error", error instanceof Error ? error.message : "unknown");
	return NextResponse.json(
		{ error: { code: "internal_error", message: "Something went wrong. Please try again." } },
		{ status: 500 },
	);
}

type Handler<C> = (request: Request, context: C) => Promise<Response>;

/** Route Handler context for dynamic segments; params are a Promise in this Next.js version. */
export type Params<K extends string> = { params: Promise<Record<K, string>> };

export function route<C>(handler: Handler<C>): Handler<C> {
	return async (request, context) => {
		try {
			return await handler(request, context);
		} catch (error) {
			return errorResponse(error);
		}
	};
}

/** Like `route()`, but every response, including errors, carries `Cache-Control: no-store`. */
export function noStore<C>(handler: Handler<C>): Handler<C> {
	const wrapped = route(handler);
	return async (request, context) => {
		const response = await wrapped(request, context);
		response.headers.set("Cache-Control", "no-store");
		return response;
	};
}

export async function parseBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		throw badRequest("Request body must be valid JSON.");
	}
	return schema.parse(body);
}

export function parseQuery<S extends z.ZodType>(request: Request, schema: S): z.infer<S> {
	const params = Object.fromEntries(new URL(request.url).searchParams);
	return schema.parse(params);
}

export function encodeCursor(value: Record<string, string | number>): string {
	return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function decodeCursor<T>(cursor: string | undefined): T | null {
	if (!cursor) return null;
	try {
		return JSON.parse(Buffer.from(cursor, "base64url").toString()) as T;
	} catch {
		throw badRequest("Invalid cursor.");
	}
}

export function csvResponse(filename: string, csv: string): Response {
	return new Response(`﻿${csv}`, {
		headers: {
			"Content-Type": "text/csv; charset=utf-8",
			"Content-Disposition": `attachment; filename="${filename}"`,
			"Cache-Control": "no-store",
		},
	});
}
