import { invitation, organization, organizationSettings } from "@attendai/db/schema";
import { BRAND_FONT_IDS, BRAND_RADII, type Theme, themeProblems } from "@attendai/shared/branding";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/services";

import { audit } from "../audit";
import { assertCan, type MemberContext } from "../context";
import { badRequest } from "../http";
import { cleanKioskCss, KIOSK_CSS_MAX_LENGTH } from "../kiosk-css";
import { getSettings } from "./organisation";

/** Logos are stored as data URLs so offline kiosks can show them. Keep them small. */
export const LOGO_MAX_BYTES = 200 * 1024;
export const KIOSK_WELCOME_MAX_LENGTH = 120;

const LOGO_TYPES = {
	"image/png": (b: Buffer) =>
		b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
	"image/jpeg": (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
	"image/webp": (b: Buffer) =>
		b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP",
} as const;

const colour = z.string().nullable();
const image = z.string().max(400_000, "That image is too large.").nullable();

export const brandingSchema = z
	.object({
		appName: z.string().trim().max(40).nullable(),
		primary: colour,
		accent: colour,
		sidebar: colour,
		background: colour,
		headingFont: z.enum(BRAND_FONT_IDS).nullable(),
		bodyFont: z.enum(BRAND_FONT_IDS).nullable(),
		radius: z.enum(Object.keys(BRAND_RADII) as [keyof typeof BRAND_RADII]).nullable(),
		logo: image,
		logoDark: image,
		icon: image,
		kioskWelcome: z.string().trim().max(KIOSK_WELCOME_MAX_LENGTH).nullable(),
		kioskCss: z.string().max(KIOSK_CSS_MAX_LENGTH).nullable(),
	})
	.partial();

export function checkLogo(dataUrl: string): string | null {
	const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
	if (!match) return "Upload a PNG, JPEG or WebP image.";
	const type = match[1] as keyof typeof LOGO_TYPES;
	const bytes = Buffer.from(match[2] ?? "", "base64");
	if (bytes.length > LOGO_MAX_BYTES) return "Keep images under 200 KB.";
	if (!LOGO_TYPES[type](bytes)) return "That file isn't the image type it claims to be.";
	return null;
}

/** Contrast of white button text on the brand colour (WCAG 2). Kept for older callers. */
export { contrast } from "@attendai/shared/branding";

type StoredTheme = Partial<
	Pick<
		Theme,
		| "appName"
		| "accent"
		| "sidebar"
		| "background"
		| "headingFont"
		| "bodyFont"
		| "radius"
		| "logoDark"
		| "icon"
	>
>;

type ThemeSource = {
	brandColour: string | null;
	logoDataUrl: string | null;
	kioskWelcome: string | null;
	kioskCss: string | null;
	theme: unknown;
};

export async function getTheme(organizationId: string): Promise<Theme> {
	return themeFromSettings(await getSettings(organizationId));
}

export function themeFromSettings(settings: ThemeSource): Theme {
	const stored = (settings.theme ?? {}) as StoredTheme;
	return {
		appName: stored.appName ?? null,
		primary: settings.brandColour,
		accent: stored.accent ?? null,
		sidebar: stored.sidebar ?? null,
		background: stored.background ?? null,
		headingFont: stored.headingFont ?? null,
		bodyFont: stored.bodyFont ?? null,
		radius: stored.radius ?? null,
		logo: settings.logoDataUrl,
		logoDark: stored.logoDark ?? null,
		icon: stored.icon ?? null,
		kioskWelcome: settings.kioskWelcome,
		kioskCss: settings.kioskCss,
	};
}

export async function updateTheme(ctx: MemberContext, input: z.infer<typeof brandingSchema>): Promise<Theme> {
	assertCan(ctx, "settings.manage");
	const current = await getTheme(ctx.organizationId);
	const next: Theme = { ...current };
	for (const key of Object.keys(input) as (keyof Theme)[]) {
		const value = input[key];
		if (value === undefined) continue;
		(next as Record<string, unknown>)[key] = typeof value === "string" ? value.trim() || null : value;
	}
	for (const key of ["primary", "accent", "sidebar", "background"] as const) {
		if (next[key]) next[key] = next[key].toLowerCase();
	}
	const problems = themeProblems(next).filter((p) => p.path in input);
	for (const key of ["logo", "logoDark", "icon"] as const) {
		const value = next[key];
		if (key in input && value) {
			const problem = checkLogo(value);
			if (problem) problems.push({ path: key, message: problem });
		}
	}
	if ("kioskCss" in input) {
		const { css, errors } = cleanKioskCss(next.kioskCss ?? "");
		if (errors.length) problems.push({ path: "kioskCss", message: errors.join("\n") });
		else next.kioskCss = css || null;
	}
	if (problems.length) throw badRequest(problems[0]?.message ?? "Check the branding.", problems);

	await db
		.update(organizationSettings)
		.set({
			brandColour: next.primary,
			logoDataUrl: next.logo,
			kioskWelcome: next.kioskWelcome,
			kioskCss: next.kioskCss,
			theme: {
				appName: next.appName,
				accent: next.accent,
				sidebar: next.sidebar,
				background: next.background,
				headingFont: next.headingFont,
				bodyFont: next.bodyFont,
				radius: next.radius,
				logoDark: next.logoDark,
				icon: next.icon,
			},
		})
		.where(eq(organizationSettings.organizationId, ctx.organizationId));
	await audit(db, ctx, {
		action: "branding.updated",
		entityType: "organisation",
		entityId: ctx.organizationId,
		metadata: { changed: Object.keys(input) },
	});
	return next;
}

/** The inviting organisation's name and theme, for the public invitation page. */
export async function invitationBrand(
	invitationId: string,
): Promise<{ organisationName: string; theme: Theme } | null> {
	const [row] = await db
		.select({ organizationId: invitation.organizationId, name: organization.name })
		.from(invitation)
		.innerJoin(organization, eq(organization.id, invitation.organizationId))
		.where(eq(invitation.id, invitationId));
	if (!row) return null;
	return { organisationName: row.name, theme: await getTheme(row.organizationId) };
}
