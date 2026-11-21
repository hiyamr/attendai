import { getKioskSetting, setKioskSetting } from "./local-db";

/**
 * Client for the AttendAI service running on this device. Requests go straight from the browser to
 * loopback; the hosted web server never contacts the device on anyone's behalf.
 */
export const VISION_URL = process.env.NEXT_PUBLIC_VISION_URL ?? "http://127.0.0.1:8765";

export class VisionError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly retryAfterSeconds?: number,
	) {
		super(message);
	}
}

type Token = { token: string; scopes: string[]; expiresAt: string; memberName?: string };

let kioskToken: Token | null = null;
let elevatedToken: Token | null = null;

export async function loadKioskToken(): Promise<Token | null> {
	if (kioskToken && new Date(kioskToken.expiresAt).getTime() > Date.now()) return kioskToken;
	try {
		const raw = await getKioskSetting("kioskToken");
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Token;
		if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
			await setKioskSetting("kioskToken", null);
			return null;
		}
		kioskToken = parsed;
		return parsed;
	} catch {
		return null;
	}
}

export async function saveKioskToken(token: Token | null) {
	kioskToken = token;
	await setKioskSetting("kioskToken", token ? JSON.stringify(token) : null).catch(() => undefined);
}

export function setElevatedToken(token: Token | null) {
	elevatedToken = token;
}

export function getElevatedToken(): Token | null {
	if (elevatedToken && new Date(elevatedToken.expiresAt).getTime() <= Date.now()) elevatedToken = null;
	return elevatedToken;
}

export function bearerFor(auth: "kiosk" | "elevated" | "none") {
	return auth === "elevated" ? getElevatedToken()?.token : auth === "kiosk" ? kioskToken?.token : undefined;
}

let captureCancel: (() => Promise<unknown>) | null = null;

/** A face capture on screen registers how to cancel itself, so a lock can cancel it first. Returns the unregister. */
export function registerCaptureCancel(cancel: () => Promise<unknown>) {
	captureCancel = cancel;
	return () => {
		if (captureCancel === cancel) captureCancel = null;
	};
}

/** Ends staff access, or with the kiosk token locks the whole kiosk. */
export async function lockVision(token: "kiosk" | "elevated") {
	const bearer = bearerFor(token);
	setElevatedToken(null);
	const cancel = captureCancel;
	captureCancel = null;
	// /lock revokes the token the capture's cancel needs, so the cancel has to land first.
	await cancel?.().catch(() => undefined);
	if (bearer) await vision("/lock", { method: "POST", json: {}, bearer }).catch(() => undefined);
}

export async function vision<T>(
	path: string,
	options: {
		method?: string;
		json?: unknown;
		token?: "kiosk" | "elevated" | "none";
		/** Sends this exact token instead of looking one up when the request goes out. */
		bearer?: string;
		signal?: AbortSignal;
	} = {},
): Promise<T> {
	const bearer = options.bearer ?? bearerFor(options.token ?? "kiosk");
	let response: Response;
	try {
		response = await fetch(`${VISION_URL}${path}`, {
			method: options.method ?? (options.json !== undefined ? "POST" : "GET"),
			headers: {
				...(options.json !== undefined ? { "Content-Type": "application/json" } : {}),
				...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
			},
			body: options.json !== undefined ? JSON.stringify(options.json) : undefined,
			signal: options.signal,
			cache: "no-store",
		});
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") throw error;
		throw new VisionError(0, "service_unreachable", "The AttendAI service on this device is not responding.");
	}
	const payload = (await response.json().catch(() => null)) as
		| { data: T }
		| {
				error: {
					code: string;
					message: string;
					retryAfterSeconds?: number;
					details?: { retryAfterSeconds?: number };
				};
		  }
		| null;
	if (!response.ok || !payload || "error" in payload) {
		const error = payload && "error" in payload ? payload.error : null;
		const retry =
			Number(response.headers.get("Retry-After")) ||
			error?.details?.retryAfterSeconds ||
			error?.retryAfterSeconds;
		throw new VisionError(
			response.status,
			error?.code ?? "unknown_error",
			error?.message ?? "The AttendAI service returned an error.",
			retry || undefined,
		);
	}
	return payload.data;
}

export type Health = {
	status: "ok";
	version: string;
	paired: boolean;
	revoked: boolean;
	deviceId?: string | null;
	ready: { camera: boolean; models: boolean; keyring: boolean };
};

/** Organisation branding from the signed roster. The CSS was checked against an allowlist on the server. */
export type KioskBranding = {
	colour: string | null;
	logo: string | null;
	welcome: string | null;
	css: string | null;
	appName?: string | null;
	accent?: string | null;
	sidebar?: string | null;
	background?: string | null;
	headingFont?: string | null;
	bodyFont?: string | null;
	radius?: string | null;
	logoDark?: string | null;
};

export type KioskStatus = {
	deviceId: string | null;
	deviceName: string | null;
	organizationName: string | null;
	paired: boolean;
	revoked: boolean;
	online: boolean;
	lastSyncAt: string | null;
	pendingCount: number;
	quarantinedCount: number;
	rejectedCount: number;
	grant: { valid: boolean; expiresAt: string | null };
	clockTrusted: boolean;
	camera: { status: "ready" | "in_use" | "unavailable" | "not_configured"; name: string | null };
	models: { ready: boolean; detector: string; recognizer: string };
	biometricStorage: { available: boolean };
	features: { face: boolean; pin: boolean; manual: boolean };
	liveness: boolean;
	branding?: KioskBranding;
	kioskLocked?: boolean;
};

export type KioskSession = {
	id: string;
	title: string;
	groupName: string | null;
	startsAt: string;
	endsAt: string;
	lateAfter: string;
	expectedCount: number;
	checkedInCount: number;
};

export type CheckinResult =
	| {
			result: "checked_in";
			student: { displayName: string };
			status: "present" | "late";
			checkedInAt: string;
			alreadyCheckedIn: boolean;
	  }
	| { result: "rejected"; reason: string; retryAfterSeconds?: number }
	| { result: "enrolled"; samples: number };

export type Feedback = {
	state: "searching" | "adjust" | "ready" | "verifying" | "done";
	hint: string | null;
	face: { x: number; y: number; w: number; h: number } | null;
	progress: number;
};

export const HINTS: Record<string, string> = {
	no_face: "Look at the camera",
	multiple_faces: "Only one person in view, please",
	too_dark: "It's too dark here. Face a light or a window",
	too_bright: "Too much light behind you. Turn slightly away from it",
	too_blurry: "Hold still for a moment",
	too_far: "Come a little closer",
	too_close: "Move back a little",
	turn_head: "Now turn your head slowly to one side",
	turn_back: "And back to the camera",
	hold_still: "Look straight at the camera",
};

export const REJECTIONS: Record<string, string> = {
	not_matched: "We couldn't confirm it's you. Try again, or use your PIN.",
	not_identified: "We couldn't tell who you are. Enter your student code and we'll check again.",
	no_face: "We couldn't see a face. Look straight at the camera and try again.",
	multiple_faces: "More than one person was in view. Step in on your own and try again.",
	too_dark: "It was too dark to check. Find better light and try again, or use your PIN.",
	too_blurry: "The picture was blurred. Hold still and try again.",
	too_bright: "There was too much light behind you. Turn away from it and try again.",
	too_far: "You were too far from the camera. Come a little closer and try again.",
	too_close: "You were too close to the camera. Move back a little and try again.",
	not_facing: "We need you looking straight at the camera. Try again.",
	liveness_failed: "The movement check didn't pass. Try again, or use your PIN.",
	liveness_incomplete:
		"We didn't see the head turn. Look at the camera, turn your head to one side when asked, then look back.",
	invalid_pin: "That code and PIN don't match. Check both and try again.",
	locked: "Too many attempts. Wait a few minutes or ask a tutor.",
	unknown_code: "We don't recognise that student code.",
	not_expected: "You're not on the list for this session. Please speak to your tutor.",
	timeout: "We couldn't get a clear view in time. Try again.",
};
