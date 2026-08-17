import {
	argon2,
	createHash,
	createPrivateKey,
	createPublicKey,
	type KeyObject,
	randomBytes,
	randomInt,
	sign,
	timingSafeEqual,
} from "node:crypto";

const ARGON2_PARAMS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 } as const;

function b64(buffer: Buffer): string {
	return buffer.toString("base64").replace(/=+$/, "");
}

export function base64url(input: Buffer | string): string {
	return Buffer.from(input).toString("base64url");
}

export function sha256(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
	return randomBytes(bytes).toString("base64url");
}

/** Human-friendly code without ambiguous characters, e.g. `K7QM-4XHT`. */
export function randomCode(groups = 2, size = 4): string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	const parts: string[] = [];
	for (let g = 0; g < groups; g++) {
		let part = "";
		for (let i = 0; i < size; i++) part += alphabet[randomInt(alphabet.length)];
		parts.push(part);
	}
	return parts.join("-");
}

export function normaliseCode(code: string): string {
	return code
		.trim()
		.toUpperCase()
		.replace(/[\s-]+/g, "");
}

export function safeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}

function argon2Derive(
	message: string,
	salt: Buffer,
	params: { memory: number; passes: number; parallelism: number; tagLength: number },
): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		argon2("argon2id", { message, nonce: salt, ...params }, (error, derived) => {
			if (error) reject(error);
			else resolve(derived);
		});
	});
}

/** Argon2id hash in PHC string format, compatible with argon2-cffi on devices. */
export async function hashSecret(secret: string): Promise<string> {
	const salt = randomBytes(16);
	const hash = await argon2Derive(secret, salt, ARGON2_PARAMS);
	const { memory, passes, parallelism } = ARGON2_PARAMS;
	return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${b64(salt)}$${b64(hash)}`;
}

const PHC_PATTERN = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export async function verifySecret(secret: string, phc: string): Promise<boolean> {
	const match = PHC_PATTERN.exec(phc);
	if (!match) return false;
	const [, memory, passes, parallelism, salt, expected] = match;
	const expectedBuffer = Buffer.from(expected ?? "", "base64");
	const derived = await argon2Derive(secret, Buffer.from(salt ?? "", "base64"), {
		memory: Number(memory),
		passes: Number(passes),
		parallelism: Number(parallelism),
		tagLength: expectedBuffer.length,
	});
	return derived.length === expectedBuffer.length && timingSafeEqual(derived, expectedBuffer);
}

export type SigningKey = { kid: string; privateKey: KeyObject; publicKeyRaw: string };

let cachedKey: { source: string; key: SigningKey } | null = null;

export function loadSigningKey(pkcs8Base64: string): SigningKey {
	if (cachedKey?.source === pkcs8Base64) return cachedKey.key;
	const privateKey = createPrivateKey({
		key: Buffer.from(pkcs8Base64, "base64"),
		format: "der",
		type: "pkcs8",
	});
	if (privateKey.asymmetricKeyType !== "ed25519")
		throw new Error("DEVICE_SIGNING_KEY must be an Ed25519 key");
	const spki = createPublicKey(privateKey).export({ format: "der", type: "spki" });
	const publicKeyRaw = base64url(spki.subarray(spki.length - 32));
	const key = { kid: sha256(publicKeyRaw).slice(0, 16), privateKey, publicKeyRaw };
	cachedKey = { source: pkcs8Base64, key };
	return key;
}

/** Compact JWS (EdDSA) over a JSON payload. */
export function signJws(key: SigningKey, typ: string, payload: unknown): string {
	const header = base64url(JSON.stringify({ alg: "EdDSA", kid: key.kid, typ }));
	const body = base64url(JSON.stringify(payload));
	const signature = sign(null, Buffer.from(`${header}.${body}`), key.privateKey);
	return `${header}.${body}.${base64url(signature)}`;
}

/** Stable JSON serialisation used for payload hashes. */
export function canonicalJson(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
	if (value && typeof value === "object") {
		const entries = Object.entries(value as Record<string, unknown>)
			.filter(([, v]) => v !== undefined)
			.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
	}
	return JSON.stringify(value);
}
