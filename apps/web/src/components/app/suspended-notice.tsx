import { ShieldAlert } from "lucide-react";

import { BrandMark } from "@/components/brand";

/** Shown instead of the app while a platform administrator has suspended the organisation. */
export function SuspendedNotice() {
	return (
		<div className="bg-background flex min-h-svh flex-col items-center justify-center gap-4 px-5 text-center">
			<BrandMark className="size-8" />
			<ShieldAlert className="text-late size-10" aria-hidden />
			<h1 className="text-2xl font-semibold tracking-[-0.02em]">This organisation is suspended</h1>
			<p className="text-muted-foreground max-w-md">
				You can&apos;t use AttendAI for this organisation right now. Attendance already recorded is kept, and
				devices hold any new check-ins until it is restored. Contact AttendAI support to find out more.
			</p>
		</div>
	);
}
