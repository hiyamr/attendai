import { z } from "zod";

export type ApiSuccess<T> = { data: T };
export type ApiError = { error: { code: string; message: string; details?: unknown } };
export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export type Page<T> = { items: T[]; nextCursor: string | null; total?: number };

export const paginationSchema = z.object({
	cursor: z.string().max(200).optional(),
	limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const ERROR_CODES = [
	"bad_request",
	"validation_failed",
	"unauthorized",
	"forbidden",
	"not_found",
	"conflict",
	"rate_limited",
	"no_active_organisation",
	"device_revoked",
	"organisation_suspended",
	"invalid_code",
	"internal_error",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
