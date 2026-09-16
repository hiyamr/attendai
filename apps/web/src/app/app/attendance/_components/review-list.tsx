"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { cn } from "@attendai/ui/lib/utils";
import { Check, RotateCcw, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { MethodLabel } from "@/components/app/status";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatDayDate, formatTime } from "@/lib/format";

import { reasonLabel } from "./labels";

export type ReviewItem = {
	id: string;
	outcome: "applied" | "ignored_overridden" | "rejected" | "pending_review" | "conflict";
	reason: string | null;
	method: "face" | "pin" | "manual";
	capturedAt: string;
	correctedAt: string;
	receivedAt: string;
	recovered: boolean;
	deviceName: string;
	sessionId: string;
	sessionTitle: string;
	sessionStartsAt: string;
	studentId: string;
	studentName: string;
};

export function ReviewList({ items, timezone }: { items: ReviewItem[]; timezone: string }) {
	return (
		<div className="space-y-3">
			<p className="text-muted-foreground text-sm">
				{items.length} check-in{items.length === 1 ? "" : "s"} waiting, newest first.
			</p>
			<ul className="space-y-3">
				{items.map((item) => (
					<ReviewCard key={item.id} item={item} timezone={timezone} />
				))}
			</ul>
		</div>
	);
}

function ReviewCard({ item, timezone }: { item: ReviewItem; timezone: string }) {
	const router = useRouter();
	const noteId = useId();
	const [note, setNote] = useState("");
	const [pending, setPending] = useState<"accepted" | "rejected" | null>(null);
	const [error, setError] = useState<string | null>(null);
	const conflict = item.outcome === "conflict";
	const clockShift = Math.round(
		(new Date(item.correctedAt).getTime() - new Date(item.capturedAt).getTime()) / 60_000,
	);

	async function decide(decision: "accepted" | "rejected") {
		setPending(decision);
		setError(null);
		try {
			const result = await api<{ applied: string | null }>(`/attendance/review/${item.id}`, {
				method: "POST",
				json: { decision, note: note.trim() || undefined },
			});
			if (decision === "rejected") toast.success(`Rejected. ${item.studentName}'s record is unchanged.`);
			else if (result.applied === "applied") toast.success(`Accepted. ${item.studentName} is checked in.`);
			else if (result.applied === "ignored_overridden")
				toast.success("Accepted. The existing record was kept because a tutor had already decided.");
			else
				toast.warning(
					"Accepted, but it could not be applied. The student may be archived or off the register.",
				);
			router.refresh();
		} catch (caught) {
			setError(errorMessage(caught));
			setPending(null);
		}
	}

	return (
		<li
			className={cn(
				"bg-surface rounded-lg border",
				conflict ? "border-absent/40" : "border-pending/60 border-dashed",
			)}
		>
			<div className="grid gap-4 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
				<div className="min-w-0 space-y-2">
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<Link
							href={`/app/students/${item.studentId}` as never}
							className="font-medium underline-offset-4 hover:underline"
						>
							{item.studentName}
						</Link>
						{conflict ? (
							<span className="border-absent/30 bg-absent-soft text-absent rounded-[5px] border px-1.5 py-0.5 text-xs font-medium">
								Conflict
							</span>
						) : null}
						{item.recovered ? (
							<span className="text-muted-foreground inline-flex items-center gap-1 rounded-[5px] border border-dashed px-1.5 py-0.5 text-xs">
								<RotateCcw className="size-3" aria-hidden />
								Recovered from a revoked device
							</span>
						) : null}
					</div>
					<p className="text-sm font-medium">{reasonLabel(item.reason) ?? "Needs a decision"}</p>
					<dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
						<div className="flex gap-2">
							<dt className="text-muted-foreground">Session</dt>
							<dd className="min-w-0 truncate">
								<Link
									href={`/app/sessions/${item.sessionId}` as never}
									className="underline-offset-4 hover:underline"
								>
									{item.sessionTitle}
								</Link>
								<span className="text-muted-foreground tabular">
									, {formatDayDate(item.sessionStartsAt, timezone)}{" "}
									{formatTime(item.sessionStartsAt, timezone)}
								</span>
							</dd>
						</div>
						<div className="flex gap-2">
							<dt className="text-muted-foreground">Device</dt>
							<dd className="min-w-0 truncate">{item.deviceName}</dd>
						</div>
						<div className="flex gap-2">
							<dt className="text-muted-foreground">Method</dt>
							<dd>
								<MethodLabel method={item.method} />
							</dd>
						</div>
						<div className="flex gap-2">
							<dt className="text-muted-foreground">Received</dt>
							<dd className="tabular">{formatDateTime(item.receivedAt, timezone)}</dd>
						</div>
						<div className="flex gap-2 sm:col-span-2">
							<dt className="text-muted-foreground">Captured</dt>
							<dd className="tabular">
								{formatDateTime(item.correctedAt, timezone)}
								{clockShift !== 0 ? (
									<span className="text-muted-foreground">
										{" "}
										(device clock said {formatDateTime(item.capturedAt, timezone)}, {Math.abs(clockShift)} min{" "}
										{clockShift > 0 ? "slow" : "fast"})
									</span>
								) : null}
							</dd>
						</div>
					</dl>
				</div>
				<div className="space-y-2 md:border-l md:pl-4">
					<Label htmlFor={noteId} className="text-sm">
						Note (optional)
					</Label>
					<Input
						id={noteId}
						value={note}
						maxLength={500}
						onChange={(e) => setNote(e.target.value)}
						placeholder="Why you decided this"
					/>
					<div className="flex flex-wrap gap-2 pt-1">
						{!conflict ? (
							<Button size="sm" onClick={() => decide("accepted")} disabled={pending !== null}>
								{pending === "accepted" ? <Spinner /> : <Check />}
								Accept
							</Button>
						) : null}
						<Button
							size="sm"
							variant={conflict ? "default" : "outline"}
							onClick={() => decide("rejected")}
							disabled={pending !== null}
						>
							{pending === "rejected" ? <Spinner /> : <X />}
							Reject
						</Button>
					</div>
					{conflict ? (
						<p className="text-muted-foreground text-xs">
							Conflicting check-ins can only be rejected. Record attendance on the session page if it is
							needed.
						</p>
					) : null}
					{error ? (
						<p role="alert" className="text-destructive text-sm">
							{error}
						</p>
					) : null}
				</div>
			</div>
		</li>
	);
}
