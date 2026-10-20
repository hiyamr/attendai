import { organizationSettings } from "@attendai/db/schema";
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

export const brandingSchema = z
	.object({
		brandColour: z
			.string()
			.regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #1f6f5c.")
			.nullable(),
		logoDataUrl: z.string().max(400_000, "The logo is too large.").nullable(),
		kioskWelcome: z.string().trim().max(KIOSK_WELCOME_MAX_LENGTH).nullable(),
		kioskCss: z.string().max(KIOSK_CSS_MAX_LENGTH).nullable(),
	})
	.partial();

export type Branding = {
	brandColour: string | null;
	logoDataUrl: string | null;
	kioskWelcome: string | null;
	kioskCss: string | null;
};

function luminance(hex: string): number {
	const channel = (i: number) => {
		const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Contrast of white button text on the brand colour (WCAG 2). */
export function contrastWithWhite(hex: string): number {
	return 1.05 / (luminance(hex) + 0.05);
}

export function checkLogo(dataUrl: string): string | null {
	const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
	if (!match) return "Upload a PNG, JPEG or WebP image.";
	const type = match[1] as keyof typeof LOGO_TYPES;
	const bytes = Buffer.from(match[2] ?? "", "base64");
	if (bytes.length > LOGO_MAX_BYTES) return "Keep the logo under 200 KB.";
	if (!LOGO_TYPES[type](bytes)) return "That file isn't the image type it claims to be.";
	return null;
}

export async function getBranding(organizationId: string): Promise<Branding> {
	const settings = await getSettings(organizationId);
	return {
		brandColour: settings.brandColour,
		logoDataUrl: settings.logoDataUrl,
		kioskWelcome: settings.kioskWelcome,
		kioskCss: settings.kioskCss,
	};
}

export async function updateBranding(
	ctx: MemberContext,
	input: z.infer<typeof brandingSchema>,
): Promise<Branding> {
	assertCan(ctx, "settings.manage");
	const next: Partial<Branding> = {};
	if (input.brandColour !== undefined) {
		if (input.brandColour && contrastWithWhite(input.brandColour) < 4.5) {
			const message = "White text isn't readable on that colour. Choose a darker shade.";
			throw badRequest(message, [{ path: "brandColour", message }]);
		}
		next.brandColour = input.brandColour ? input.brandColour.toLowerCase() : null;
	}
	if (input.logoDataUrl !== undefined) {
		if (input.logoDataUrl) {
			const problem = checkLogo(input.logoDataUrl);
			if (problem) throw badRequest(problem, [{ path: "logoDataUrl", message: problem }]);
		}
		next.logoDataUrl = input.logoDataUrl || null;
	}
	if (input.kioskWelcome !== undefined) next.kioskWelcome = input.kioskWelcome || null;
	if (input.kioskCss !== undefined) {
		const { css, errors } = cleanKioskCss(input.kioskCss ?? "");
		if (errors.length) {
			throw badRequest(errors[0] ?? "The CSS isn't allowed.", [
				{ path: "kioskCss", message: errors.join("\n") },
			]);
		}
		next.kioskCss = css || null;
	}
	await getSettings(ctx.organizationId);
	await db
		.update(organizationSettings)
		.set(next)
		.where(eq(organizationSettings.organizationId, ctx.organizationId));
	await audit(db, ctx, {
		action: "branding.updated",
		entityType: "organisation",
		entityId: ctx.organizationId,
		metadata: { changed: Object.keys(next) },
	});
	return getBranding(ctx.organizationId);
}
