import { generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { commandExists, dockerRunning, findUv, log, root, run } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const skipSeed = args.has("--no-seed");
const problems = [];

const [major] = process.versions.node.split(".").map(Number);
if ((major ?? 0) < 22) problems.push("Node.js 22 or newer is needed. Install it from nodejs.org.");
if (!commandExists("pnpm")) problems.push("pnpm is missing. Run `corepack enable` and try again.");
const uv = findUv();
if (!uv)
	problems.push("uv is missing. Install it with `winget install astral-sh.uv`, then open a new terminal.");
if (problems.length) {
	for (const problem of problems) log("error", problem);
	process.exit(1);
}

const envPath = join(root, "apps", "web", ".env");
const existing = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
const has = (key) => new RegExp(`^${key}=.+`, "m").test(existing);
const additions = [];
if (!has("BETTER_AUTH_SECRET")) additions.push(`BETTER_AUTH_SECRET=${randomBytes(32).toString("base64url")}`);
if (!has("BETTER_AUTH_URL")) additions.push("BETTER_AUTH_URL=http://localhost:3001");
if (!has("DATABASE_URL")) additions.push("DATABASE_URL=postgres://postgres:password@localhost:5432/attendai");
if (!has("DEVICE_SIGNING_KEY")) {
	const { privateKey } = generateKeyPairSync("ed25519");
	additions.push(
		`DEVICE_SIGNING_KEY=${privateKey.export({ format: "der", type: "pkcs8" }).toString("base64")}`,
	);
}
if (additions.length) {
	writeFileSync(envPath, `${existing.trimEnd()}${existing ? "\n" : ""}${additions.join("\n")}\n`);
	log("setup", `Wrote ${additions.length} setting${additions.length === 1 ? "" : "s"} to apps/web/.env.`);
} else {
	log("setup", "apps/web/.env already has everything it needs.");
}

log("setup", "Generating environment types…");
run("pnpm", ["env:generate"]);

log("setup", "Installing the attendance service's Python packages…");
if (!run(uv, ["sync"], { cwd: join(root, "services", "vision") })) process.exit(1);
log("setup", "Downloading and checking the face models…");
if (!run(uv, ["run", "attendai-vision", "models", "download"], { cwd: join(root, "services", "vision") }))
	process.exit(1);

if (!dockerRunning()) {
	log(
		"warn",
		"Docker isn't running, so the database wasn't prepared. Start Docker Desktop and run `pnpm bootstrap` again.",
	);
	process.exit(0);
}
log("db", "Starting PostgreSQL…");
if (!run("docker", ["compose", "-f", "packages/db/docker-compose.yml", "up", "-d", "--wait"]))
	process.exit(1);
log("db", "Applying migrations…");
if (!run("pnpm", ["--filter", "@attendai/db", "db:migrate"])) process.exit(1);
if (!skipSeed) {
	log("db", "Adding demonstration data (use --no-seed to skip)…");
	if (!run("pnpm", ["--filter", "web", "db:seed"])) process.exit(1);
}
log("setup", "Done. Run `pnpm dev` to start the web app and the attendance service.");
