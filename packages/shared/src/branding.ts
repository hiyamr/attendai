/** Group colour names. Kept here, free of zod, because public pages show group colours too. */
export const GROUP_COLOURS = ["moss", "clay", "ink", "ochre", "plum", "slate"] as const;
export type GroupColour = (typeof GROUP_COLOURS)[number];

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

/** OKLCH lightness (0 to 1), chroma and hue (degrees) of a hex colour. */
function toOklch(hex: string): { l: number; c: number; h: number } {
	const lin = (i: number) => {
		const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
		return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	};
	const [r, g, b] = [lin(1), lin(3), lin(5)];
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	const c = Math.sqrt(A * A + B * B);
	const h = ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
	return { l: L, c, h };
}

const ok = (l: number, c: number, h: number, alpha?: number) =>
	`oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)}${alpha === undefined ? "" : ` / ${alpha}`})`;

/**
 * A neutral palette in the brand's hue, so greys, borders and panels belong to the brand instead
 * of AttendAI's green. Chroma stays low so it reads as tinted grey, not colour.
 */
function neutrals(h: number, mode: "light" | "dark"): string[] {
	if (mode === "light") {
		return [
			`--background: ${ok(0.982, 0.005, h)}`,
			`--foreground: ${ok(0.21, 0.025, h)}`,
			"--surface: oklch(1 0 0)",
			"--card: oklch(1 0 0)",
			"--popover: oklch(1 0 0)",
			`--secondary: ${ok(0.945, 0.012, h)}`,
			`--secondary-hover: ${ok(0.915, 0.016, h)}`,
			`--muted: ${ok(0.955, 0.01, h)}`,
			`--muted-foreground: ${ok(0.47, 0.025, h)}`,
			`--accent: ${ok(0.955, 0.012, h)}`,
			`--border: ${ok(0.91, 0.012, h)}`,
			`--border-strong: ${ok(0.84, 0.018, h)}`,
			`--input: ${ok(0.84, 0.018, h)}`,
			`--rule: ${ok(0.93, 0.01, h)}`,
			`--status-pending: ${ok(0.55, 0.02, h)}`,
			`--sidebar: ${ok(0.965, 0.01, h)}`,
			`--sidebar-accent: ${ok(0.925, 0.016, h)}`,
			`--shadow-pop: 0 1px 2px ${ok(0.2, 0.03, h, 0.06)}, 0 8px 24px -6px ${ok(0.2, 0.03, h, 0.16)}`,
		];
	}
	return [
		`--background: ${ok(0.165, 0.014, h)}`,
		`--foreground: ${ok(0.94, 0.008, h)}`,
		`--surface: ${ok(0.2, 0.016, h)}`,
		`--card: ${ok(0.2, 0.016, h)}`,
		`--popover: ${ok(0.22, 0.018, h)}`,
		`--secondary: ${ok(0.255, 0.018, h)}`,
		`--secondary-hover: ${ok(0.295, 0.02, h)}`,
		`--muted: ${ok(0.24, 0.018, h)}`,
		`--muted-foreground: ${ok(0.72, 0.022, h)}`,
		`--accent: ${ok(0.26, 0.02, h)}`,
		`--border: ${ok(0.29, 0.02, h)}`,
		`--border-strong: ${ok(0.37, 0.024, h)}`,
		`--input: ${ok(0.37, 0.024, h)}`,
		`--rule: ${ok(0.25, 0.018, h)}`,
		`--status-pending: ${ok(0.66, 0.02, h)}`,
		`--sidebar: ${ok(0.185, 0.016, h)}`,
		`--sidebar-accent: ${ok(0.255, 0.02, h)}`,
	];
}

/**
 * CSS variables for a theme. `scope` is ":root" for a whole page or a class such as
 * ".brand-preview" for a preview box (which switches modes with its own `dark` class).
 * Invalid values are skipped, so the output only ever contains checked colours, numbers and known fonts.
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
		light: page ? "html:root:not(.dark)" : `${scope}:not(.dark)`,
		dark: page ? "html.dark:root" : `${scope}.dark`,
	};
	const p = isHex(theme.primary) && contrast(theme.primary, "#ffffff") >= 4.5 ? theme.primary : null;
	const hueSource = p ?? (isHex(theme.sidebar) ? theme.sidebar : null);
	if (hueSource) {
		const { h, c } = toOklch(hueSource);
		// Near-greys have no meaningful hue: keep AttendAI's neutrals for them.
		if (c > 0.02) {
			light.push(...neutrals(h, "light"));
			dark.push(...neutrals(h, "dark"));
		}
	}
	if (p) {
		const { l, c, h } = toOklch(p);
		const darkChroma = Math.min(Math.max(c, 0.06), 0.15);
		light.push(
			`--primary: ${p}`,
			`--primary-hover: ${ok(Math.max(l - 0.07, 0.12), c, h)}`,
			"--primary-foreground: #ffffff",
			`--primary-soft: ${ok(0.95, Math.min(c, 0.045), h)}`,
			`--ring: ${ok(Math.min(l + 0.08, 0.6), c, h)}`,
			`--sidebar-primary: ${p}`,
			`--chart-1: ${p}`,
		);
		dark.push(
			`--primary: ${ok(0.76, darkChroma, h)}`,
			`--primary-hover: ${ok(0.82, darkChroma * 0.9, h)}`,
			`--primary-foreground: ${ok(0.17, 0.03, h)}`,
			`--primary-soft: ${ok(0.3, Math.min(c, 0.06), h)}`,
			`--ring: ${ok(0.76, darkChroma, h)}`,
			`--sidebar-primary: ${ok(0.76, darkChroma, h)}`,
			`--chart-1: ${ok(0.72, darkChroma, h)}`,
		);
	}
	if (isHex(theme.accent)) both.push(`--brand-accent: ${theme.accent}`, `--chart-2: ${theme.accent}`);
	if (isHex(theme.sidebar)) {
		const fg = readableOn(theme.sidebar);
		const onDark = fg === "#ffffff";
		// Primary-coloured details inside the sidebar use the accent if it stands out, otherwise the text colour.
		// 4.5:1 because it's also used for small text, such as the initials badge.
		const areaPrimary =
			isHex(theme.accent) && contrast(theme.accent, theme.sidebar) >= 4.5 ? theme.accent : fg;
		const sidebar = [
			`--sidebar: ${theme.sidebar}`,
			`--sidebar-foreground: ${fg}`,
			`--sidebar-accent: color-mix(in oklch, ${theme.sidebar} 86%, ${fg})`,
			`--sidebar-accent-foreground: ${fg}`,
			`--sidebar-border: color-mix(in oklch, ${theme.sidebar} 80%, ${fg})`,
		];
		// A dark brand sidebar looks right in both modes; a light one only in light mode.
		light.push(...sidebar);
		if (onDark) dark.push(...sidebar);
		// Areas marked data-brand-sidebar (dashboard sidebar, kiosk header) take the sidebar colour,
		// with text, borders and panels adjusted to stay readable on it.
		const area = [
			`--surface: color-mix(in oklch, ${theme.sidebar} 88%, ${fg})`,
			`--muted: color-mix(in oklch, ${theme.sidebar} 86%, ${fg})`,
			`--muted-foreground: color-mix(in oklch, ${fg} 70%, ${theme.sidebar})`,
			`--foreground: ${fg}`,
			`--border: color-mix(in oklch, ${theme.sidebar} 78%, ${fg})`,
			`--border-strong: color-mix(in oklch, ${theme.sidebar} 66%, ${fg})`,
			`--primary: ${areaPrimary}`,
			// Soft badges sit darker than a dark sidebar (lighter than a light one) so their text keeps its contrast.
			`--primary-soft: color-mix(in oklch, ${theme.sidebar} 80%, ${onDark ? "black" : "white"})`,
			// Inherited text was resolved further up the page, so set the colours here too.
			`color: ${fg}`,
			`background-color: ${theme.sidebar}`,
		];
		const areaSelectors = onDark
			? [`${sel.light} [data-brand-sidebar]`, `${sel.dark} [data-brand-sidebar]`]
			: [`${sel.light} [data-brand-sidebar]`];
		extra.push(`${areaSelectors.join(", ")} { ${area.join("; ")}; }`);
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
	if (!page) blocks.push(`${scope} { font-family: var(--font-grotesk); color: var(--foreground); }`);
	if (heading) {
		const s = page ? "" : `${scope} `;
		blocks.push(`${s}h1, ${s}h2, ${s}h3 { font-family: var(--brand-heading-font); }`);
	}
	return blocks.join("\n");
}
