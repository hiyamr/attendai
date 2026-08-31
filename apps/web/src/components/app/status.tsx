import { type AttendanceDisplayStatus, METHOD_LABELS, STATUS_LABELS } from "@attendai/shared/attendance";
import { cn } from "@attendai/ui/lib/utils";
import { Check, Clock3, Minus, ScanFace, ShieldCheck, UserRoundCheck, X } from "lucide-react";

const STYLES: Record<AttendanceDisplayStatus, string> = {
	present: "bg-present-soft text-present border-present/25",
	late: "bg-late-soft text-late border-late/30",
	absent: "bg-absent-soft text-absent border-absent/25",
	excused: "bg-excused-soft text-excused border-excused/25",
	not_recorded: "bg-transparent text-pending border-pending/50 border-dashed",
};

const ICONS: Record<AttendanceDisplayStatus, typeof Check> = {
	present: Check,
	late: Clock3,
	absent: X,
	excused: ShieldCheck,
	not_recorded: Minus,
};

export function StatusPill({
	status,
	className,
	compact,
}: {
	status: AttendanceDisplayStatus | null | undefined;
	className?: string;
	compact?: boolean;
}) {
	const value = status ?? "not_recorded";
	const Icon = ICONS[value];
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1 rounded-[5px] border px-1.5 text-xs font-medium whitespace-nowrap",
				STYLES[value],
				className,
			)}
		>
			<Icon className="size-3.5" strokeWidth={2.25} aria-hidden />
			{compact ? <span className="sr-only">{STATUS_LABELS[value]}</span> : STATUS_LABELS[value]}
		</span>
	);
}

const METHOD_ICONS = { face: ScanFace, pin: Clock3, manual: UserRoundCheck } as const;

export function MethodLabel({ method }: { method: "face" | "pin" | "manual" | null | undefined }) {
	if (!method) return <span className="text-muted-foreground">–</span>;
	const Icon = method === "pin" ? KeypadIcon : METHOD_ICONS[method];
	return (
		<span className="text-muted-foreground inline-flex items-center gap-1.5 text-sm">
			<Icon className="size-3.5" aria-hidden />
			{METHOD_LABELS[method]}
		</span>
	);
}

function KeypadIcon({ className }: { className?: string }) {
	return (
		<svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
			{[2.5, 8, 13.5].flatMap((cx) =>
				[2.5, 8, 13.5].map((cy) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.5" />),
			)}
		</svg>
	);
}

export const STATUS_SWATCH: Record<AttendanceDisplayStatus, string> = {
	present: "var(--status-present)",
	late: "var(--status-late)",
	absent: "var(--status-absent)",
	excused: "var(--status-excused)",
	not_recorded: "var(--status-pending)",
};
