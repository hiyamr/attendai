import { themeCss } from "@attendai/shared/branding";
import Link from "next/link";

import { Wordmark } from "@/components/brand";
import { invitationBrand } from "@/server/services/branding";

/**
 * Invitations come from an organisation, so the page wears its branding: logo, name, colours and
 * fonts. AttendAI's wordmark only appears when the organisation hasn't set any branding.
 */
export default async function InvitationLayout({
	children,
	params,
}: {
	children: React.ReactNode;
	params: Promise<{ id: string }>;
}) {
	const { id } = await params;
	const brand = await invitationBrand(id);
	const theme = brand?.theme;
	const css = theme ? themeCss(theme) : "";
	const name = theme?.appName ?? brand?.organisationName ?? null;
	const branded = Boolean(theme && (theme.logo || theme.logoDark || theme.appName || theme.primary));
	return (
		<div className="flex min-h-svh flex-col">
			{css ? <style>{css}</style> : null}
			<header className="flex h-16 items-center gap-3 px-5 sm:px-8">
				{branded && theme ? (
					<span className="flex items-center gap-3 font-semibold tracking-[-0.01em]">
						{theme.logo ? (
							// biome-ignore lint/performance/noImgElement: data URL logo from the organisation theme
							<img
								src={theme.logo}
								alt=""
								className={
									theme.logoDark
										? "h-9 w-auto max-w-44 object-contain dark:hidden"
										: "h-9 w-auto max-w-44 object-contain"
								}
							/>
						) : null}
						{theme.logoDark ? (
							// biome-ignore lint/performance/noImgElement: data URL logo from the organisation theme
							<img
								src={theme.logoDark}
								alt=""
								className={
									theme.logo
										? "hidden h-9 w-auto max-w-44 object-contain dark:block"
										: "h-9 w-auto max-w-44 object-contain"
								}
							/>
						) : null}
						<span>{name}</span>
					</span>
				) : (
					<Link href="/" className="focus-visible:ring-ring rounded-md outline-none focus-visible:ring-2">
						<Wordmark />
					</Link>
				)}
			</header>
			<main className="flex flex-1 items-start justify-center px-5 pt-[8vh] pb-16 sm:px-8">
				<div className="w-full max-w-[25rem]">{children}</div>
			</main>
			<footer className="text-muted-foreground flex flex-wrap justify-center gap-x-5 gap-y-1 px-5 pb-6 text-xs">
				{branded ? <span>{name} uses AttendAI for attendance</span> : null}
				<Link href="/privacy" className="hover:text-foreground">
					Privacy and security
				</Link>
			</footer>
		</div>
	);
}
