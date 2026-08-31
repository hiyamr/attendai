"use client";

import { can, type Permission, type Role } from "@attendai/shared/permissions";
import { createContext, use } from "react";

export type OrgContextValue = {
	organizationId: string;
	organizationName: string;
	timezone: string;
	role: Role;
	memberId: string;
	userId: string;
	userName: string;
	userEmail: string;
};

const OrgContext = createContext<OrgContextValue | null>(null);

export function OrgProvider({ value, children }: { value: OrgContextValue; children: React.ReactNode }) {
	return <OrgContext value={value}>{children}</OrgContext>;
}

export function useOrg(): OrgContextValue {
	const value = use(OrgContext);
	if (!value) throw new Error("useOrg must be used inside the app shell");
	return value;
}

export function useCan(permission: Permission): boolean {
	return can(useOrg().role, permission);
}
