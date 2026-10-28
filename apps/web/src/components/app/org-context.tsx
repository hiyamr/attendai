"use client";

import { can, type Permission, type Role } from "@attendai/shared/permissions";
import { createContext, use } from "react";

export type OrgContextValue = {
	organizationId: string;
	organizationName: string;
	/** The organisation's identity from its theme, shown ahead of AttendAI's. */
	brand?: {
		appName: string | null;
		logo: string | null;
		logoDark: string | null;
		/** true: dark brand sidebar, false: light brand sidebar, null: AttendAI's default sidebar. */
		sidebarDark: boolean | null;
	};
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
