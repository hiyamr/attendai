import postcss, { type ChildNode, type Container } from "postcss";

/**
 * Organisation CSS for the kiosk. Owners can restyle how the kiosk looks, not how it works:
 * only cosmetic properties are allowed, nothing can load from another site, and the kiosk applies
 * the rules inside `@scope (.kiosk-brand) to (.kiosk-protected)` so the status icons, check-in
 * buttons, keypads and staff tools are never touched.
 */
export const KIOSK_CSS_MAX_LENGTH = 20_000;

const ALLOWED_PROPERTIES = new Set([
	"color",
	"background",
	"background-color",
	"background-image",
	"border",
	"border-color",
	"border-style",
	"border-width",
	"border-top",
	"border-right",
	"border-bottom",
	"border-left",
	"border-radius",
	"box-shadow",
	"text-shadow",
	"outline-color",
	"accent-color",
	"font-family",
	"font-weight",
	"font-style",
	"letter-spacing",
	"text-transform",
	"text-decoration",
	"text-align",
	"padding",
	"padding-top",
	"padding-right",
	"padding-bottom",
	"padding-left",
	"gap",
]);

const FORBIDDEN_VALUE = /url\s*\(|image-set\s*\(|expression\s*\(|javascript:|@import|<|\\|attr\s*\(/i;

export type KioskCssResult = { css: string; errors: string[] };

export function cleanKioskCss(input: string): KioskCssResult {
	const errors: string[] = [];
	const source = input.trim();
	if (!source) return { css: "", errors };
	if (source.length > KIOSK_CSS_MAX_LENGTH) {
		return {
			css: "",
			errors: [`Keep the CSS under ${KIOSK_CSS_MAX_LENGTH.toLocaleString("en-GB")} characters.`],
		};
	}
	if (/<|\\/.test(source)) {
		return { css: "", errors: ["Remove any < characters and backslash escapes."] };
	}
	let root: ReturnType<typeof postcss.parse>;
	try {
		root = postcss.parse(source);
	} catch (error) {
		const reason = error instanceof Error && "reason" in error ? String(error.reason) : "it couldn't be read";
		return { css: "", errors: [`The CSS has a syntax error: ${reason}.`] };
	}

	const check = (container: Container, insideMedia: boolean) => {
		container.each((node: ChildNode) => {
			if (node.type === "comment") {
				node.remove();
				return;
			}
			if (node.type === "atrule") {
				if (node.name === "media" && !insideMedia && !FORBIDDEN_VALUE.test(node.params)) {
					check(node, true);
					return;
				}
				errors.push(`@${node.name} isn't allowed. Only @media is.`);
				node.remove();
				return;
			}
			if (node.type === "rule") {
				if (/[{}]/.test(node.selector) || /:root|\bhtml\b|\bbody\b/.test(node.selector)) {
					errors.push(
						`The selector "${node.selector}" isn't allowed. Style elements inside the kiosk instead.`,
					);
					node.remove();
					return;
				}
				node.each((child) => {
					if (child.type === "comment") {
						child.remove();
						return;
					}
					if (child.type !== "decl") {
						errors.push(`Nested rules aren't allowed inside "${node.selector}".`);
						child.remove();
						return;
					}
					const property = child.prop.toLowerCase();
					if (property.startsWith("--")) {
						errors.push(`Custom properties like ${child.prop} aren't allowed.`);
						child.remove();
					} else if (!ALLOWED_PROPERTIES.has(property)) {
						errors.push(
							`${child.prop} isn't allowed. Kiosk CSS can change colours, fonts, borders and spacing only.`,
						);
						child.remove();
					} else if (FORBIDDEN_VALUE.test(child.value)) {
						errors.push(`The value of ${child.prop} can't load files or run code.`);
						child.remove();
					}
				});
				return;
			}
			errors.push("Only rules and @media blocks are allowed.");
			node.remove();
		});
	};
	check(root, false);
	return { css: errors.length ? "" : root.toString().trim(), errors: [...new Set(errors)] };
}

export const KIOSK_CSS_ALLOWED = [...ALLOWED_PROPERTIES];
