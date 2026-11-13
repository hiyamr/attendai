export const ROLES = ["owner", "admin", "tutor"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
	owner: "Owner",
	admin: "Administrator",
	tutor: "Tutor",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
	owner: "Full control, including deleting the organisation and transferring ownership.",
	admin: "Manages members, devices, policies and every group.",
	tutor:
		"Runs sessions and records attendance for the groups they are assigned to. Can't add students or sessions.",
};

export type Permission =
	| "organisation.update"
	| "organisation.delete"
	| "members.manage"
	| "settings.manage"
	| "students.read"
	| "students.write"
	| "students.archive"
	| "students.import"
	| "students.export"
	| "students.pin"
	| "consent.manage"
	| "groups.read"
	| "groups.write"
	| "sessions.read"
	| "sessions.write"
	| "sessions.run"
	| "attendance.correct"
	| "attendance.review"
	| "reports.read"
	| "devices.read"
	| "devices.manage"
	| "devices.elevate.staff"
	| "devices.elevate.biometric"
	| "devices.elevate.admin"
	| "audit.read"
	| "data.export"
	| "retention.manage";

const TUTOR: Permission[] = [
	"students.read",
	"students.pin",
	"consent.manage",
	"groups.read",
	"sessions.read",
	"sessions.run",
	"attendance.correct",
	"reports.read",
	"devices.elevate.staff",
	"devices.elevate.biometric",
];

const ADMIN: Permission[] = [
	...TUTOR,
	"students.write",
	"sessions.write",
	"devices.read",
	"organisation.update",
	"members.manage",
	"settings.manage",
	"students.archive",
	"students.import",
	"students.export",
	"groups.write",
	"attendance.review",
	"devices.manage",
	"devices.elevate.admin",
	"audit.read",
	"data.export",
	"retention.manage",
];

const OWNER: Permission[] = [...ADMIN, "organisation.delete"];

const MATRIX: Record<Role, ReadonlySet<Permission>> = {
	owner: new Set(OWNER),
	admin: new Set(ADMIN),
	tutor: new Set(TUTOR),
};

export function isRole(value: string): value is Role {
	return (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, permission: Permission): boolean {
	return MATRIX[role].has(permission);
}

/** Tutors are limited to groups they are assigned to; admins and owners see everything. */
export function hasOrganisationWideAccess(role: Role): boolean {
	return role === "owner" || role === "admin";
}

/**
 * Which pages each role can open. The navigation, the settings tabs and the page guards all use
 * this, so a page is either shown and allowed, or hidden and denied. Longest prefix wins.
 */
export const PAGE_ACCESS: { prefix: string; permission: Permission }[] = [
	{ prefix: "/app/sessions/new", permission: "sessions.write" },
	{ prefix: "/app/sessions", permission: "sessions.read" },
	{ prefix: "/app/students/new", permission: "students.write" },
	{ prefix: "/app/students/import", permission: "students.import" },
	{ prefix: "/app/students", permission: "students.read" },
	{ prefix: "/app/groups", permission: "groups.read" },
	{ prefix: "/app/attendance/review", permission: "attendance.review" },
	{ prefix: "/app/attendance", permission: "sessions.read" },
	{ prefix: "/app/reports", permission: "reports.read" },
	{ prefix: "/app/devices", permission: "devices.read" },
	{ prefix: "/app/settings/organisation", permission: "organisation.update" },
	{ prefix: "/app/settings/branding", permission: "settings.manage" },
	{ prefix: "/app/settings/members", permission: "members.manage" },
	{ prefix: "/app/settings/email", permission: "settings.manage" },
	{ prefix: "/app/settings/attendance", permission: "settings.manage" },
	{ prefix: "/app/settings/privacy", permission: "settings.manage" },
	{ prefix: "/app/settings/retention", permission: "retention.manage" },
	{ prefix: "/app/settings/exports", permission: "data.export" },
];

export function pagePermission(path: string): Permission | null {
	const match = PAGE_ACCESS.filter(
		(entry) => path === entry.prefix || path.startsWith(`${entry.prefix}/`),
	).sort((a, b) => b.prefix.length - a.prefix.length)[0];
	return match?.permission ?? null;
}

export function canOpenPage(role: Role, path: string): boolean {
	const permission = pagePermission(path);
	return permission === null || can(role, permission);
}

export const ELEVATION_SCOPES = ["staff", "biometric_admin", "device_admin"] as const;
export type ElevationScope = (typeof ELEVATION_SCOPES)[number];

export const ELEVATION_PERMISSION: Record<ElevationScope, Permission> = {
	staff: "devices.elevate.staff",
	biometric_admin: "devices.elevate.biometric",
	device_admin: "devices.elevate.admin",
};
