import {
	DM_Sans,
	Figtree,
	IBM_Plex_Sans,
	Inter,
	Lato,
	Lora,
	Manrope,
	Merriweather,
	Montserrat,
	Nunito_Sans,
	Open_Sans,
	Outfit,
	Playfair_Display,
	Poppins,
	Roboto,
	Schibsted_Grotesk,
	Source_Sans_3,
	Work_Sans,
} from "next/font/google";

/**
 * Fonts organisations can choose for their theme. Next self-hosts them, and with preload off the
 * browser only downloads a font when a theme actually uses it. Next requires each loader to be a
 * module-level constant with literal options.
 */
const base = Schibsted_Grotesk({ variable: "--font-grotesk-base", subsets: ["latin"], display: "swap" });
const inter = Inter({ variable: "--font-brand-inter", subsets: ["latin"], display: "swap", preload: false });
const roboto = Roboto({
	variable: "--font-brand-roboto",
	subsets: ["latin"],
	display: "swap",
	preload: false,
	weight: ["400", "500", "700"],
});
const openSans = Open_Sans({
	variable: "--font-brand-open-sans",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const lato = Lato({
	variable: "--font-brand-lato",
	subsets: ["latin"],
	display: "swap",
	preload: false,
	weight: ["400", "700"],
});
const montserrat = Montserrat({
	variable: "--font-brand-montserrat",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const poppins = Poppins({
	variable: "--font-brand-poppins",
	subsets: ["latin"],
	display: "swap",
	preload: false,
	weight: ["400", "500", "600", "700"],
});
const sourceSans = Source_Sans_3({
	variable: "--font-brand-source-sans",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const nunitoSans = Nunito_Sans({
	variable: "--font-brand-nunito-sans",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const workSans = Work_Sans({
	variable: "--font-brand-work-sans",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const plexSans = IBM_Plex_Sans({
	variable: "--font-brand-ibm-plex-sans",
	subsets: ["latin"],
	display: "swap",
	preload: false,
	weight: ["400", "500", "600", "700"],
});
const dmSans = DM_Sans({
	variable: "--font-brand-dm-sans",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const figtree = Figtree({
	variable: "--font-brand-figtree",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const manrope = Manrope({
	variable: "--font-brand-manrope",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const outfit = Outfit({
	variable: "--font-brand-outfit",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});
const merriweather = Merriweather({
	variable: "--font-brand-merriweather",
	subsets: ["latin"],
	display: "swap",
	preload: false,
	weight: ["400", "700"],
});
const lora = Lora({ variable: "--font-brand-lora", subsets: ["latin"], display: "swap", preload: false });
const playfair = Playfair_Display({
	variable: "--font-brand-playfair",
	subsets: ["latin"],
	display: "swap",
	preload: false,
});

export const fontVariables = [
	base,
	inter,
	roboto,
	openSans,
	lato,
	montserrat,
	poppins,
	sourceSans,
	nunitoSans,
	workSans,
	plexSans,
	dmSans,
	figtree,
	manrope,
	outfit,
	merriweather,
	lora,
	playfair,
]
	.map((font) => font.variable)
	.join(" ");
