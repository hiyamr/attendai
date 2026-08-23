import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, platform } from "node:os";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const isWindows = platform() === "win32";

const colours = { web: 36, vision: 35, db: 33, setup: 32, warn: 33, error: 31 };

export function log(tag, message) {
	const code = colours[tag] ?? 37;
	process.stdout.write(`\x1b[${code}m[${tag}]\x1b[0m ${message}\n`);
}

export function commandExists(command, args = ["--version"]) {
	const result = spawnSync(command, args, { stdio: "ignore", shell: isWindows });
	return result.status === 0;
}

/** uv installed through winget is not always on PATH in an already-open terminal. */
export function findUv() {
	if (commandExists("uv")) return "uv";
	const candidates = isWindows
		? [
				join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WinGet", "Links", "uv.exe"),
				join(homedir(), ".local", "bin", "uv.exe"),
			]
		: [join(homedir(), ".local", "bin", "uv"), join(homedir(), ".cargo", "bin", "uv")];
	return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

export function dockerRunning() {
	return spawnSync("docker", ["info"], { stdio: "ignore", shell: isWindows }).status === 0;
}

export function run(command, args, options = {}) {
	const result = spawnSync(command, args, { stdio: "inherit", shell: isWindows, cwd: root, ...options });
	return result.status === 0;
}

export function portFree(port) {
	return new Promise((resolvePort) => {
		const server = createServer()
			.once("error", () => resolvePort(false))
			.once("listening", () => server.close(() => resolvePort(true)))
			.listen(port, "127.0.0.1");
	});
}

/** Starts a long-running child with prefixed output. */
export function start(tag, command, args, options = {}) {
	const child = spawn(command, args, {
		cwd: root,
		shell: isWindows,
		stdio: ["ignore", "pipe", "pipe"],
		env: { ...process.env, FORCE_COLOR: "1", ...options.env },
		...options,
	});
	const pipe = (stream) => {
		let buffer = "";
		stream.on("data", (chunk) => {
			buffer += chunk.toString();
			const lines = buffer.split(/\r?\n/);
			buffer = lines.pop() ?? "";
			for (const line of lines) if (line.trim()) log(tag, line);
		});
	};
	pipe(child.stdout);
	pipe(child.stderr);
	return child;
}

export function killTree(child) {
	if (!child || child.exitCode !== null) return;
	if (isWindows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
	else child.kill("SIGTERM");
}
