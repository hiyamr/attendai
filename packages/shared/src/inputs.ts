import { z } from "zod";

import { GROUP_COLOURS } from "./branding";

/** Field rules shared by the server's input schemas and the dashboard forms, so the two can't drift. */

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
export const passwordField = z
	.string()
	.min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
	.max(PASSWORD_MAX, `Use ${PASSWORD_MAX} characters or fewer.`);

export const studentFields = {
	givenName: z.string().trim().min(1, "Enter a given name.").max(80, "Use 80 characters or fewer."),
	familyName: z.string().trim().max(80, "Use 80 characters or fewer."),
	code: z
		.string()
		.trim()
		.max(24, "Use 24 characters or fewer.")
		.regex(/^[A-Za-z0-9-]*$/, "Use letters, numbers and hyphens only."),
	email: z.union([
		z.literal(""),
		z.email("Enter a valid email address, or leave it blank.").max(160, "Use 160 characters or fewer."),
	]),
	notes: z.string().trim().max(2000, "Keep notes under 2,000 characters."),
	groupIds: z.array(z.string()).max(50),
};

export const groupFields = {
	name: z.string().trim().min(1, "Give the group a name.").max(80, "Use 80 characters or fewer."),
	description: z.string().trim().max(500, "Keep it under 500 characters."),
	colour: z.enum(GROUP_COLOURS),
	tutorMemberIds: z.array(z.string()).max(50),
};
