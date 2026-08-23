import { existsSync } from "node:fs";
import { join } from "node:path";

import { dockerRunning, findUv, killTree, log, portFree, root, run, start } from "./lib.mjs";

const children = [];
let stopping = false;

function stop(code = 0) {
	if (stopping) return;
	stopping = true;
	log("setup", "Stopping…");
	for (const child of children) killTree(child);
	process.exit(code);
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

if (!existsSync(join(root, "apps", "web", ".env"))) {
	log("error", "apps/web/.env is missing. Run `pnpm bootstrap` first.");
	process.exit(1);
}

for (const [port, name] of [
	[3001, "the web app"],
	[8765, "the attendance service"],
]) {
	if (!(await portFree(port))) {
		log(
			"error",
			`Port ${port} is already in use, so ${name} can't start. Close whatever is using it and try again.`,
		);
		process.exit(1);
	}
}

if (dockerRunning()) {
	log("db", "Starting PostgreSQL in Docker…");
	if (!run("docker", ["compose", "-f", "packages/db/docker-compose.yml", "up", "-d", "--wait"])) {
		log("error", "PostgreSQL did not start. Check Docker Desktop and try again.");
		process.exit(1);
	}
	log("db", "Applying database migrations…");
	if (!run("pnpm", ["--filter", "@attendai/db", "db:migrate"])) {
		log("error", "Migrations failed. The output above says why.");
		process.exit(1);
	}
} else {
	log(
		"warn",
		"Docker isn't running, so PostgreSQL wasn't started. The kiosk and attendance service still work; sign-in and the dashboard need the database. Start Docker Desktop and run `pnpm dev` again when you need them.",
	);
}

children.push(start("web", "pnpm", ["--filter", "web", "dev"]));

const uv = findUv();
if (!uv) {
	log(
		"warn",
		"uv isn't installed, so the attendance service wasn't started. Install it with `winget install astral-sh.uv`.",
	);
} else if (!existsSync(join(root, "services", "vision", "models", "face_recognition_sface_2021dec.onnx"))) {
	log(
		"warn",
		"The face models haven't been downloaded. Run `pnpm bootstrap` (or `pnpm models:download`) first.",
	);
	children.push(
		start("vision", uv, ["run", "attendai-vision", "serve"], { cwd: join(root, "services", "vision") }),
	);
} else {
	children.push(
		start("vision", uv, ["run", "attendai-vision", "serve"], { cwd: join(root, "services", "vision") }),
	);
}

log("setup", "Web app: http://localhost:3001   Kiosk: http://localhost:3001/kiosk   Press Ctrl+C to stop.");

for (const child of children) {
	child.on("exit", (code) => {
		if (!stopping && code !== 0 && code !== null) {
			log("error", "A process stopped unexpectedly. Shutting down the rest.");
			stop(code);
		}
	});
}
