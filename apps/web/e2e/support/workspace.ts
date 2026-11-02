import type { APIRequestContext } from "@playwright/test";

/** Creates an organisation with a group, students, PINs and a session starting now, through the real API. */
export async function createWorkspace(request: APIRequestContext, baseUrl: string) {
	const origin = { Origin: baseUrl };
	const email = `owner-${Date.now()}@e2e.test`;
	const password = "e2e-password-long-enough";
	const signUp = await request.post(`${baseUrl}/api/auth/sign-up/email`, {
		data: { name: "Erin Owner", email, password },
		headers: origin,
	});
	if (!signUp.ok()) throw new Error(`sign-up failed: ${signUp.status()} ${await signUp.text()}`);
	const org = await request.post(`${baseUrl}/api/auth/organization/create`, {
		data: { name: "Offline Test Tutoring", slug: `offline-${Date.now()}` },
		headers: origin,
	});
	if (!org.ok()) throw new Error(`organisation failed: ${org.status()} ${await org.text()}`);
	const orgId = (await org.json()).id as string;
	const active = await request.post(`${baseUrl}/api/auth/organization/set-active`, {
		data: { organizationId: orgId },
		headers: origin,
	});
	if (!active.ok()) throw new Error(`set-active failed: ${active.status()}`);

	const api = async <T>(
		method: "GET" | "POST" | "PUT" | "PATCH",
		path: string,
		data?: unknown,
	): Promise<T> => {
		const response = await request.fetch(`${baseUrl}/api/v1${path}`, { method, data, headers: origin });
		const body = await response.json();
		if (!response.ok())
			throw new Error(`${method} ${path} failed: ${response.status()} ${JSON.stringify(body)}`);
		return body.data as T;
	};

	await api("PATCH", "/organisation/settings", { timezone: "Europe/London" });
	// The owner's own kiosk passphrase, for the staff tools. It reaches the device in the roster.
	const staffPassphrase = "erin opens the staff tools";
	const { staffCode } = await api<{ staffCode: string }>("PUT", "/me/kiosk-passphrase", {
		passphrase: staffPassphrase,
	});
	const group = await api<{ id: string }>("POST", "/groups", { name: "Evening Maths", colour: "moss" });
	const students = [];
	for (const [givenName, familyName, code, pin] of [
		["Maya", "Okafor", "401201", "482915"],
		["Tom", "Hughes", "401202", "739461"],
		["Priya", "Shah", "401203", "615283"],
	] as const) {
		const created = await api<{ id: string }>("POST", "/students", {
			givenName,
			familyName,
			code,
			groupIds: [group.id],
		});
		await api("PUT", `/students/${created.id}/pin`, { pin });
		students.push({ id: created.id, code, pin, name: `${givenName} ${familyName}` });
	}
	const start = new Date(Date.now() + 2 * 60_000);
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat("en-CA", {
			timeZone: "Europe/London",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		})
			.formatToParts(start)
			.map((p) => [p.type, p.value]),
	);
	const session = await api<{ id: string }>("POST", "/sessions", {
		title: "Evening Maths",
		groupId: group.id,
		date: `${parts.year}-${parts.month}-${parts.day}`,
		startTime: `${parts.hour}:${parts.minute}`,
		durationMinutes: 90,
	});
	const pairing = await api<{ code: string }>("POST", "/devices/pairing-codes", { groupIds: [group.id] });
	return { api, group, students, session, pairingCode: pairing.code, staffPassphrase, staffCode };
}
