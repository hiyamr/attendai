import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Wordmark } from "@/components/brand";
import { getMemberContext, getSession } from "@/server/context";
import { setupProgress } from "@/server/services/analytics";
import { groupOptions } from "@/server/services/groups";
import { getOrganisation, getSettings } from "@/server/services/organisation";

import { OnboardingFlow } from "./onboarding-flow";

export const metadata: Metadata = { title: "Set up your workspace" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ new?: string }> }) {
	const session = await getSession();
	if (!session) redirect("/sign-in?next=/onboarding");
	const { new: createNew } = await searchParams;
	const ctx = createNew ? null : await getMemberContext();

	let initial = null;
	if (ctx) {
		const [settings, organisation, groups, progress] = await Promise.all([
			getSettings(ctx.organizationId),
			getOrganisation(ctx.organizationId),
			groupOptions(ctx),
			setupProgress(ctx),
		]);
		initial = {
			organizationName: organisation.name,
			role: ctx.role,
			onboarding: settings.onboarding,
			progress,
			groups,
			settings: {
				timezone: settings.timezone,
				lateThresholdMinutes: settings.lateThresholdMinutes,
				windowOpensMinutesBefore: settings.windowOpensMinutesBefore,
				windowClosesMinutesAfter: settings.windowClosesMinutesAfter,
				checkInFace: settings.checkInFace,
				checkInPin: settings.checkInPin,
				checkInManual: settings.checkInManual,
				biometricEnabled: settings.biometricEnabled,
			},
		};
	}

	return (
		<div className="min-h-svh">
			<header className="flex h-16 items-center justify-between px-5 sm:px-8">
				<Wordmark />
				{ctx ? (
					<Link
						href="/app"
						className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
					>
						Finish later
					</Link>
				) : null}
			</header>
			<main className="mx-auto w-full max-w-5xl px-5 pt-6 pb-20 sm:px-8">
				<OnboardingFlow userName={session.user.name} initial={initial} />
			</main>
		</div>
	);
}
