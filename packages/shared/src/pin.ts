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
