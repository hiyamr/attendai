export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly details?: unknown,
	) {
		super(message);
	}

	fieldErrors(): Record<string, string> {
		if (!Array.isArray(this.details)) return {};
		return Object.fromEntries(
			(this.details as { path?: string; message?: string }[])
				.filter((d) => d.path)
				.map((d) => [d.path as string, d.message ?? "Invalid value"]),
		);
	}
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
	const { json, headers, ...rest } = init;
	let response: Response;
	try {
		response = await fetch(`/api/v1${path}`, {
			...rest,
			headers: {
				...(json !== undefined ? { "Content-Type": "application/json" } : {}),
				...headers,
			},
			body: json !== undefined ? JSON.stringify(json) : rest.body,
			credentials: "same-origin",
		});
	} catch {
		throw new ApiError(0, "network_error", "You appear to be offline. Check your connection and try again.");
	}
	if (response.status === 204) return undefined as T;
	const payload = (await response.json().catch(() => null)) as
		| { data: T }
		| { error: { code: string; message: string; details?: unknown } }
		| null;
	if (!response.ok || !payload || "error" in payload) {
		const error = payload && "error" in payload ? payload.error : null;
		throw new ApiError(
			response.status,
			error?.code ?? "unknown_error",
			error?.message ?? "Something went wrong. Please try again.",
			error?.details,
		);
	}
	return payload.data;
}

export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) return error.message;
	if (error instanceof Error) return error.message;
	return "Something went wrong. Please try again.";
}
