import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export const repoRoot = resolve(__dirname, "..", "..", "..", "..");
const isWindows = process.platform === "win32";

export function uvPath(): string {
	const candidates = [
		join(process.env.LOCALAPPDATA ?? "", "Microsoft", "WinGet", "Links", "uv.exe"),
		join(homedir(), ".local", "bin", isWindows ? "uv.exe" : "uv"),
	];
	return candidates.find((c) => existsSync(c)) ?? "uv";
}

export class ManagedProcess {
	private child: ChildProcess | null = null;
	readonly output: string[] = [];

	constructor(
		readonly name: string,
		readonly command: string,
		readonly args: string[],
		readonly options: { cwd: string; env: Record<string, string> },
	) {}

	start() {
		const quoted = this.args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg));
		this.child = spawn(
			isWindows ? [this.command, ...quoted].join(" ") : this.command,
			isWindows ? [] : this.args,
			{
				cwd: this.options.cwd,
				env: { ...process.env, ...this.options.env },
				shell: isWindows,
				detached: !isWindows,
				stdio: ["ignore", "pipe", "pipe"],
			},
		);
		const collect = (chunk: Buffer) => {
			this.output.push(chunk.toString());
			if (this.output.length > 400) this.output.shift();
		};
		this.child.stdout?.on("data", collect);
		this.child.stderr?.on("data", collect);
	}

	stop() {
		const child = this.child;
		this.child = null;
		if (!child || child.exitCode !== null) return;
		if (isWindows) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
		else if (child.pid) {
			try {
				process.kill(-child.pid, "SIGKILL");
			} catch {
				// The group has already exited.
			}
		}
	}

	tail(lines = 40) {
		return this.output.join("").split(/\r?\n/).slice(-lines).join("\n");
	}
}

export async function waitForUrl(url: string, timeoutMs: number, accept = (status: number) => status < 500) {
	const deadline = Date.now() + timeoutMs;
	let last = "";
	while (Date.now() < deadline) {
		try {
			const response = await fetch(url, { headers: { Host: new URL(url).host } });
			if (accept(response.status)) return;
			last = `status ${response.status}`;
		} catch (error) {
			last = String(error);
		}
		await new Promise((r) => setTimeout(r, 500));
	}
	throw new Error(`${url} did not become ready within ${timeoutMs}ms (${last})`);
}

export function runSync(command: string, args: string[], cwd: string, env: Record<string, string>) {
	// pnpm is a .cmd shim on Windows, so it needs a shell; one command string avoids Node's DEP0190 warning.
	const shell = isWindows && command === "pnpm";
	const result = spawnSync(shell ? [command, ...args].join(" ") : command, shell ? [] : args, {
		cwd,
		env: { ...process.env, ...env },
		shell,
		encoding: "utf8",
	});
	if (result.status !== 0)
		throw new Error(`${command} ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`);
	return result.stdout;
}

/** Drops and recreates a database in the local Postgres container, then applies every migration. */
export function freshDatabase(name: string): string {
	const psql = (sql: string) =>
		runSync("docker", ["exec", "attendai-postgres", "psql", "-U", "postgres", "-c", sql], repoRoot, {});
	psql(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
	psql(`CREATE DATABASE ${name}`);
	const url = `postgres://postgres:password@localhost:5432/${name}`;
	runSync("pnpm", ["--filter", "@attendai/db", "db:migrate"], repoRoot, { DATABASE_URL: url });
	return url;
}
