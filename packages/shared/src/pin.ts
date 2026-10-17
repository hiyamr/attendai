export const PIN_MIN_LENGTH = 6;
export const PIN_MAX_LENGTH = 8;

export function validatePin(pin: string): string | null {
	if (!/^\d+$/.test(pin)) return "Use digits only.";
	if (pin.length < PIN_MIN_LENGTH || pin.length > PIN_MAX_LENGTH) {
		return `Use between ${PIN_MIN_LENGTH} and ${PIN_MAX_LENGTH} digits.`;
	}
	if (/^(\d)\1+$/.test(pin)) return "Avoid repeating a single digit.";
	const digits = [...pin].map(Number);
	const ascending = digits.every((d, i) => i === 0 || d === ((digits[i - 1] ?? 0) + 1) % 10);
	const descending = digits.every((d, i) => i === 0 || d === ((digits[i - 1] ?? 0) + 9) % 10);
	if (ascending || descending) return "Avoid simple sequences such as 123456.";
	return null;
}

/** Personal passphrase a staff member types at the kiosk to open staff tools. */
export const PASSPHRASE_MIN_LENGTH = 8;
export const PASSPHRASE_MAX_LENGTH = 128;

const OBVIOUS = new Set([
	"password",
	"password1",
	"12345678",
	"123456789",
	"qwertyui",
	"qwerty123",
	"attendai",
	"letmein1",
]);

export function validateKioskPassphrase(passphrase: string): string | null {
	if (passphrase.length < PASSPHRASE_MIN_LENGTH) return `Use at least ${PASSPHRASE_MIN_LENGTH} characters.`;
	if (passphrase.length > PASSPHRASE_MAX_LENGTH) return `Use ${PASSPHRASE_MAX_LENGTH} characters or fewer.`;
	if (/^(.)\1+$/.test(passphrase)) return "Avoid repeating a single character.";
	if (OBVIOUS.has(passphrase.toLowerCase()))
		return "That one is too easy to guess. Try a few words together.";
	return null;
}
