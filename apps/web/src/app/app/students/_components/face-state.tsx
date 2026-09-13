import { cn } from "@attendai/ui/lib/utils";
import { ScanFace } from "lucide-react";

/** Consent and enrolment for face verification, in the planner's solid (confirmed) and dashed (pending) language. */
export function FaceState({ consent, enrolled }: { consent: boolean; enrolled: boolean }) {
	if (!consent) return <span className="text-muted-foreground text-sm">No consent</span>;
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1 rounded-[5px] border px-1.5 text-xs whitespace-nowrap",
				enrolled
					? "border-present/30 bg-present-soft text-present"
					: "border-pending/50 text-pending border-dashed",
			)}
		>
			<ScanFace className="size-3.5" aria-hidden />
			{enrolled ? "Enrolled" : "Consented, not enrolled"}
		</span>
	);
}
