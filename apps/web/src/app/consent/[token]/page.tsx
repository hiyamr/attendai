import { themeCss } from "@attendai/shared/branding";
import { consentNotice, noticeVersion } from "@attendai/shared/consent";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getTheme } from "@/server/services/branding";
import { viewConsentLink } from "@/server/services/consent";

import { ConsentChoice } from "./consent-choice";

export const metadata: Metadata = {
	title: "Face check-in consent",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};

export default async function ConsentPage({ params }: { params: Promise<{ token: string }> }) {
	const { token } = await params;
	const view = await viewConsentLink(token);
	if (!view) notFound();
	const theme = await getTheme(view.organizationId);
	const css = themeCss(theme);
	const name = theme.appName ?? view.organisationName;
	const sections = consentNotice(view.organisationName, { sharing: view.sharingOffered });

	return (
		<div className="bg-background min-h-svh px-5 py-10">
			{css ? <style>{css}</style> : null}
			<main className="mx-auto max-w-xl space-y-6">
				<div className="flex items-center gap-3 text-sm font-semibold">
					{theme.logo ? (
						// biome-ignore lint/performance/noImgElement: data URL logo from the organisation theme
						<img
							src={theme.logo}
							alt={name}
							className={
								theme.logoDark
									? "h-10 w-auto max-w-48 object-contain dark:hidden"
									: "h-10 w-auto max-w-48 object-contain"
							}
						/>
					) : null}
					{theme.logoDark ? (
						// biome-ignore lint/performance/noImgElement: data URL logo from the organisation theme
						<img
							src={theme.logoDark}
							alt={name}
							className={
								theme.logo
									? "hidden h-10 w-auto max-w-48 object-contain dark:block"
									: "h-10 w-auto max-w-48 object-contain"
							}
						/>
					) : null}
					{theme.logo || theme.logoDark ? (
						theme.appName ? (
							<span>{theme.appName}</span>
						) : null
					) : (
						<span>{name}</span>
					)}
				</div>
				<div className="space-y-2">
					<h1 className="text-2xl font-semibold tracking-[-0.02em]">
						Hi {view.firstName}, would you like to check in by face?
					</h1>
					<p className="text-muted-foreground">Please read this first. It takes about a minute.</p>
				</div>
				<div className="bg-surface divide-y rounded-lg border">
					{sections.map((section) => (
						<section key={section.title} className="space-y-1 px-4 py-3">
							<h2 className="font-semibold">{section.title}</h2>
							<p className="text-sm leading-relaxed">{section.body}</p>
						</section>
					))}
				</div>
				<ConsentChoice
					token={token}
					initialConsent={view.consent}
					initialSharing={view.sharing}
					sharingOffered={view.sharingOffered}
					canGrant={view.canGrant}
					expired={view.expired}
					organisationName={view.organisationName}
				/>
				<p className="text-muted-foreground text-xs">
					Notice version {noticeVersion(view.sharingOffered)}. {name} uses AttendAI for attendance.
				</p>
			</main>
		</div>
	);
}
