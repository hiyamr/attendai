// AttendAI service worker.
// Caches the kiosk and offline pages plus Next.js static assets so the kiosk can reload without a
// connection. Signed-in pages and API responses are never cached. Requests to the local attendance
// service (a different origin) are never intercepted.
const VERSION = "v4";
const SHELL_CACHE = `attendai-shell-${VERSION}`;
const STATIC_CACHE = `attendai-static-${VERSION}`;
const SHELL_PAGES = ["/kiosk", "/offline"];
const SHELL_ASSETS = ["/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/manifest.webmanifest"];
const STATIC_PATTERN = /\/_next\/static\/[^"'\s)]+/g;

async function cacheStaticFrom(html) {
	const urls = [...new Set(html.match(STATIC_PATTERN) ?? [])];
	if (!urls.length) return;
	const cache = await caches.open(STATIC_CACHE);
	await Promise.all(
		urls.map(async (url) => {
			if (await cache.match(url)) return;
			try {
				const response = await fetch(url, { cache: "no-cache" });
				if (response.ok) await cache.put(url, response);
			} catch {
				// A missing chunk is fetched again the next time the page loads online.
			}
		}),
	);
}

async function refreshShellPage(path) {
	const response = await fetch(path, { cache: "reload", credentials: "omit" });
	if (!response.ok) throw new Error(`Could not fetch ${path}`);
	const cache = await caches.open(SHELL_CACHE);
	const forCache = response.clone();
	const forScan = response.clone();
	await cache.put(path, forCache);
	await cacheStaticFrom(await forScan.text());
	return response;
}

self.addEventListener("install", (event) => {
	event.waitUntil(
		(async () => {
			const shell = await caches.open(SHELL_CACHE);
			await Promise.all(
				SHELL_ASSETS.map((asset) =>
					shell.add(new Request(asset, { cache: "reload" })).catch(() => undefined),
				),
			);
			await Promise.all(SHELL_PAGES.map((page) => refreshShellPage(page).catch(() => undefined)));
		})(),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		(async () => {
			const keep = new Set([SHELL_CACHE, STATIC_CACHE]);
			const keys = await caches.keys();
			await Promise.all(
				keys.filter((key) => key.startsWith("attendai-") && !keep.has(key)).map((key) => caches.delete(key)),
			);
			await self.clients.claim();
		})(),
	);
});

self.addEventListener("message", (event) => {
	if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function withTimeout(promise, ms) {
	return Promise.race([
		promise,
		new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms)),
	]);
}

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (url.pathname.startsWith("/api/")) return;

	if (url.pathname.startsWith("/_next/static/")) {
		event.respondWith(
			(async () => {
				const cache = await caches.open(STATIC_CACHE);
				const cached = await cache.match(url.pathname);
				if (cached) return cached;
				const response = await fetch(request);
				if (response.ok) await cache.put(url.pathname, response.clone());
				return response;
			})(),
		);
		return;
	}

	if (request.mode !== "navigate") return;

	const shellPage = SHELL_PAGES.find((page) => url.pathname === page);
	if (shellPage) {
		event.respondWith(
			(async () => {
				try {
					return await withTimeout(refreshShellPage(shellPage), 4000);
				} catch {
					const cached = await caches.match(shellPage, { cacheName: SHELL_CACHE });
					return cached ?? Response.error();
				}
			})(),
		);
		return;
	}

	event.respondWith(
		(async () => {
			try {
				return await fetch(request);
			} catch {
				const fallback = await caches.match("/offline", { cacheName: SHELL_CACHE });
				return fallback ?? Response.error();
			}
		})(),
	);
});
