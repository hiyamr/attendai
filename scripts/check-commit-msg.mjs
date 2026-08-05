import { readFileSync } from "node:fs";

const TYPES = ["feat", "fix", "refactor", "perf", "style", "test", "build", "ci", "chore", "revert", "docs"];
const pattern = new RegExp(`^(${TYPES.join("|")})(\\([a-z0-9][a-z0-9/-]*\\))?!?: [a-z0-9].*[^.\\s]$`);

const file = process.argv[2];
if (!file) {
	console.error("Usage: check-commit-msg <commit-msg-file>");
	process.exit(2);
}

const subject =
	readFileSync(file, "utf8")
		.split(/\r?\n/)
		.find((line) => line.trim() !== "" && !line.startsWith("#")) ?? "";

if (/^(Merge|Revert) /.test(subject)) process.exit(0);

const problems = [];
if (!pattern.test(subject)) {
	problems.push("Subject must follow `type(scope): description` using a lowercase type and scope.");
	problems.push(`Allowed types: ${TYPES.join(", ")}.`);
	problems.push("Start the description in lowercase and do not end it with a full stop.");
}
if (subject.length > 100) problems.push("Keep the subject within 100 characters.");

if (problems.length > 0) {
	console.error(`Invalid commit message: "${subject}"`);
	for (const problem of problems) console.error(`  - ${problem}`);
	process.exit(1);
}
