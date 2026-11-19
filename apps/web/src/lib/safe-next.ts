/** Where to go after signing in: only a page on this site, so a crafted link cannot send people elsewhere. */
export function safeNext(value: string | null, origin: string) {
	if (!value) return "/app";
	try {
		const url = new URL(value, origin);
		return url.origin === origin ? `${url.pathname}${url.search}${url.hash}` : "/app";
	} catch {
		return "/app";
	}
}
