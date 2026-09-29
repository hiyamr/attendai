import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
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

/** A port is busy if anything accepts a connection on it, whichever address it listens on. */
export async function portFree(port) {
	const accepts = (host) =>
		new Promise((resolvePort) => {
			const socket = connect({ port, host });
			const done = (value) => {
				socket.destroy();
				resolvePort(value);
			};
			socket.setTimeout(800, () => done(false));
			socket.once("connect", () => done(true));
			socket.once("error", () => done(false));
		});
	const [ipv4, ipv6] = await Promise.all([accepts("127.0.0.1"), accepts("::1")]);
	return !ipv4 && !ipv6;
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
