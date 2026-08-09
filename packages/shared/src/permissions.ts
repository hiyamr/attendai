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
	tutor: "Runs sessions and records attendance for the groups they are assigned to.",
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
	"students.write",
	"students.pin",
	"consent.manage",
	"groups.read",
	"sessions.read",
	"sessions.write",
	"sessions.run",
	"attendance.correct",
	"reports.read",
	"devices.read",
	"devices.elevate.staff",
	"devices.elevate.biometric",
];

const ADMIN: Permission[] = [
	...TUTOR,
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

export const ELEVATION_SCOPES = ["staff", "biometric_admin", "device_admin"] as const;
export type ElevationScope = (typeof ELEVATION_SCOPES)[number];

export const ELEVATION_PERMISSION: Record<ElevationScope, Permission> = {
	staff: "devices.elevate.staff",
	biometric_admin: "devices.elevate.biometric",
	device_admin: "devices.elevate.admin",
};
