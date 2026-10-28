/**
 * Organisation themes. Owners pick colours, fonts, corner style, logos and an app name; the same
 * theme styles the dashboard, the kiosk, the consent page and emails. Only validated values reach
 * the generated CSS (hex colours and ids from the lists below), so a theme can't inject anything.
 */

export const BRAND_FONTS = [
	{
		id: "default",
		label: "Schibsted Grotesk (AttendAI default)",
		stack: "var(--font-grotesk-base)",
		serif: false,
	},
	{
		id: "system",
		label: "System font",
		stack: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
		serif: false,
	},
	{ id: "inter", label: "Inter", stack: "var(--font-brand-inter)", serif: false },
	{ id: "roboto", label: "Roboto", stack: "var(--font-brand-roboto)", serif: false },
	{ id: "open-sans", label: "Open Sans", stack: "var(--font-brand-open-sans)", serif: false },
	{ id: "lato", label: "Lato", stack: "var(--font-brand-lato)", serif: false },
	{ id: "montserrat", label: "Montserrat", stack: "var(--font-brand-montserrat)", serif: false },
	{ id: "poppins", label: "Poppins", stack: "var(--font-brand-poppins)", serif: false },
	{ id: "source-sans", label: "Source Sans 3", stack: "var(--font-brand-source-sans)", serif: false },
	{ id: "nunito-sans", label: "Nunito Sans", stack: "var(--font-brand-nunito-sans)", serif: false },
	{ id: "work-sans", label: "Work Sans", stack: "var(--font-brand-work-sans)", serif: false },
	{ id: "ibm-plex-sans", label: "IBM Plex Sans", stack: "var(--font-brand-ibm-plex-sans)", serif: false },
	{ id: "dm-sans", label: "DM Sans", stack: "var(--font-brand-dm-sans)", serif: false },
	{ id: "figtree", label: "Figtree", stack: "var(--font-brand-figtree)", serif: false },
	{ id: "manrope", label: "Manrope", stack: "var(--font-brand-manrope)", serif: false },
	{ id: "outfit", label: "Outfit", stack: "var(--font-brand-outfit)", serif: false },
	{ id: "merriweather", label: "Merriweather (serif)", stack: "var(--font-brand-merriweather)", serif: true },
	{ id: "lora", label: "Lora (serif)", stack: "var(--font-brand-lora)", serif: true },
	{ id: "playfair", label: "Playfair Display (serif)", stack: "var(--font-brand-playfair)", serif: true },
] as const;

export type BrandFontId = (typeof BRAND_FONTS)[number]["id"];
export const BRAND_FONT_IDS = BRAND_FONTS.map((f) => f.id) as [BrandFontId, ...BrandFontId[]];

export const BRAND_RADII = { sharp: "0.125rem", standard: "0.5rem", rounded: "0.875rem" } as const;
export type BrandRadius = keyof typeof BRAND_RADII;

export type Theme = {
	/** Shown instead of "AttendAI" in the sidebar, kiosk and consent page. */
	appName: string | null;
	/** Buttons, links and focus rings. Must be dark enough for white text. */
	primary: string | null;
	/** Small highlights such as the active navigation marker. */
	accent: string | null;
	/** Dashboard sidebar and kiosk header. Text colour is picked automatically. */
	sidebar: string | null;
	/** Light page background. */
	background: string | null;
	headingFont: BrandFontId | null;
	bodyFont: BrandFontId | null;
	radius: BrandRadius | null;
	/** Logo for light backgrounds, logo for dark backgrounds, square app icon: data URLs. */
	logo: string | null;
	logoDark: string | null;
	icon: string | null;
	kioskWelcome: string | null;
	kioskCss: string | null;
};

export const EMPTY_THEME: Theme = {
	appName: null,
	primary: null,
	accent: null,
	sidebar: null,
	background: null,
	headingFont: null,
	bodyFont: null,
	radius: null,
	logo: null,
	logoDark: null,
	icon: null,
	kioskWelcome: null,
	kioskCss: null,
};

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (value: string | null | undefined): value is string => Boolean(value && HEX.test(value));

function luminance(hex: string): number {
	const channel = (i: number) => {
		const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2 contrast ratio between two hex colours. */
export function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
	return (hi + 0.05) / (lo + 0.05);
}

const DARK_TEXT = "#16201c";
/** White or near-black, whichever reads better on the colour. */
export function readableOn(hex: string): string {
	return contrast(hex, "#ffffff") >= contrast(hex, DARK_TEXT) ? "#ffffff" : DARK_TEXT;
}

export type ThemeProblem = { path: keyof Theme; message: string };

/** Colour, font and shape rules. Logos and CSS are checked separately on the server. */
export function themeProblems(theme: Partial<Theme>): ThemeProblem[] {
	const problems: ThemeProblem[] = [];
	for (const key of ["primary", "accent", "sidebar", "background"] as const) {
		const value = theme[key];
		if (value && !isHex(value)) problems.push({ path: key, message: "Use a colour like #1f6f5c." });
	}
	if (isHex(theme.primary) && contrast(theme.primary, "#ffffff") < 4.5) {
		problems.push({
			path: "primary",
			message: "White text isn't readable on that colour. Choose a darker shade.",
		});
	}
	if (isHex(theme.accent) && contrast(theme.accent, "#ffffff") < 3 && contrast(theme.accent, DARK_TEXT) < 3) {
		problems.push({ path: "accent", message: "That accent won't stand out. Choose a stronger colour." });
	}
	if (isHex(theme.sidebar) && contrast(theme.sidebar, readableOn(theme.sidebar)) < 4.5) {
		problems.push({ path: "sidebar", message: "Text won't be readable on that sidebar colour." });
	}
	if (isHex(theme.background) && contrast(theme.background, DARK_TEXT) < 12) {
		problems.push({
			path: "background",
			message: "The page background needs to be very light so text stays readable.",
		});
	}
	if (theme.headingFont && !BRAND_FONT_IDS.includes(theme.headingFont)) {
		problems.push({ path: "headingFont", message: "Choose a font from the list." });
	}
	if (theme.bodyFont && !BRAND_FONT_IDS.includes(theme.bodyFont)) {
		problems.push({ path: "bodyFont", message: "Choose a font from the list." });
	}
	if (theme.radius && !(theme.radius in BRAND_RADII))
		problems.push({ path: "radius", message: "Choose a corner style." });
	if (theme.appName && theme.appName.length > 40)
		problems.push({ path: "appName", message: "Keep the name to 40 characters." });
	return problems;
}

function fontStack(id: BrandFontId | null): string | null {
	const font = BRAND_FONTS.find((f) => f.id === id);
	if (!font) return null;
	return `${font.stack}, ${font.serif ? "ui-serif, Georgia, serif" : "ui-sans-serif, system-ui, sans-serif"}`;
}

/**
 * CSS variables for a theme. `scope` is ":root" for a whole page or a class such as
 * ".brand-preview" for a preview box. Dark mode keeps the organisation's hue but lightens it.
 * Invalid values are skipped, so the output only ever contains checked colours and known fonts.
 */
export function themeCss(theme: Partial<Theme>, scope = ":root"): string {
	// Three groups so light colours never leak into dark mode:
	// both: shape, fonts, accent and a dark brand sidebar. light/dark: colours for that mode only.
	const both: string[] = [];
	const light: string[] = [];
	const dark: string[] = [];
	const extra: string[] = [];
	const page = scope === ":root";
	const sel = {
		both: page ? "html:root" : scope,
		light: page ? "html:root:not(.dark)" : `html:not(.dark) ${scope}`,
		dark: page ? "html.dark:root" : `html.dark ${scope}`,
	};
	const p = isHex(theme.primary) && contrast(theme.primary, "#ffffff") >= 4.5 ? theme.primary : null;
	if (p) {
		light.push(
			`--primary: ${p}`,
			`--primary-hover: color-mix(in oklch, ${p} 84%, black)`,
			"--primary-foreground: #ffffff",
			`--primary-soft: color-mix(in oklch, ${p} 12%, white)`,
			`--ring: ${p}`,
			`--sidebar-primary: ${p}`,
		);
		dark.push(
			`--primary: color-mix(in oklch, ${p} 58%, white)`,
			`--primary-hover: color-mix(in oklch, ${p} 48%, white)`,
			"--primary-foreground: #0f1412",
			`--primary-soft: color-mix(in oklch, ${p} 32%, black)`,
			`--ring: color-mix(in oklch, ${p} 58%, white)`,
			`--sidebar-primary: color-mix(in oklch, ${p} 58%, white)`,
		);
	}
	if (isHex(theme.accent)) both.push(`--brand-accent: ${theme.accent}`);
	if (isHex(theme.sidebar)) {
		const fg = readableOn(theme.sidebar);
		const onDark = fg === "#ffffff";
		// Primary-coloured details inside the sidebar use the accent if it stands out, otherwise the text colour.
		const areaPrimary = isHex(theme.accent) && contrast(theme.accent, theme.sidebar) >= 3 ? theme.accent : fg;
		const sidebar = [
			`--sidebar: ${theme.sidebar}`,
			`--sidebar-foreground: ${fg}`,
			`--sidebar-accent: color-mix(in oklch, ${theme.sidebar} 84%, ${fg})`,
			`--sidebar-accent-foreground: ${fg}`,
			`--sidebar-border: color-mix(in oklch, ${theme.sidebar} 78%, ${fg})`,
		];
		// A dark brand sidebar looks right in both modes; a light one only in light mode.
		(onDark ? both : light).push(...sidebar);
		// Areas marked data-brand-sidebar (dashboard sidebar, kiosk header) take the sidebar colour,
		// with text, borders and panels adjusted to stay readable on it.
		const area = [
			`--surface: color-mix(in oklch, ${theme.sidebar} 90%, ${fg})`,
			`--muted: color-mix(in oklch, ${theme.sidebar} 86%, ${fg})`,
			`--muted-foreground: color-mix(in oklch, ${fg} 72%, ${theme.sidebar})`,
			`--foreground: ${fg}`,
			`--border: color-mix(in oklch, ${theme.sidebar} 76%, ${fg})`,
			`--border-strong: color-mix(in oklch, ${theme.sidebar} 66%, ${fg})`,
			`--primary: ${areaPrimary}`,
			`--primary-soft: color-mix(in oklch, ${theme.sidebar} 78%, ${fg})`,
			// Inherited text was resolved further up the page, so set the colours here too.
			`color: ${fg}`,
			`background-color: ${theme.sidebar}`,
		];
		const areaSelector = `${onDark ? sel.both : sel.light} [data-brand-sidebar]`;
		extra.push(`${areaSelector} { ${area.join("; ")}; }`);
	}
	if (isHex(theme.background) && contrast(theme.background, DARK_TEXT) >= 12) {
		light.push(`--background: ${theme.background}`);
	}
	if (theme.radius && theme.radius in BRAND_RADII) both.push(`--radius: ${BRAND_RADII[theme.radius]}`);
	const body = fontStack(theme.bodyFont ?? null);
	if (body) both.push(`--font-grotesk: ${body}`);
	const heading = fontStack(theme.headingFont ?? null);
	if (heading) both.push(`--brand-heading-font: ${heading}`);
	const blocks: string[] = [];
	if (both.length) blocks.push(`${sel.both} { ${both.join("; ")}; }`);
	if (light.length) blocks.push(`${sel.light} { ${light.join("; ")}; }`);
	if (dark.length) blocks.push(`${sel.dark} { ${dark.join("; ")}; }`);
	blocks.push(...extra);
	if (body && !page) blocks.push(`${scope} { font-family: var(--font-grotesk); }`);
	if (heading) {
		const s = page ? "" : `${scope} `;
		blocks.push(`${s}h1, ${s}h2, ${s}h3 { font-family: var(--brand-heading-font); }`);
	}
	return blocks.join("\n");
}
