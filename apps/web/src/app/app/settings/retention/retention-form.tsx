"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FieldShell } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";

import { Panel, SaveActions } from "../_components/settings-ui";

type Values = { eventRetentionDays: number; auditRetentionDays: number };
type Summary = { events: number; audit: number; codes: number; notifications: number };

const LIMITS = {
	eventRetentionDays: { min: 30, max: 3650 },
	auditRetentionDays: { min: 90, max: 3650 },
} as const;

function problem(key: keyof Values, raw: string): string | undefined {
	const { min, max } = LIMITS[key];
	const value = Number(raw);
	if (raw.trim() === "" || !Number.isInteger(value) || value < min || value > max) {
		return `Enter a whole number of days from ${min} to ${max.toLocaleString("en-GB")}.`;
	}
	return undefined;
}

export function RetentionForm({ initial, canEdit }: { initial: Values; canEdit: boolean }) {
	const router = useRouter();
	const id = useId();
	const [saved, setSaved] = useState(initial);
	const [raw, setRaw] = useState({
		eventRetentionDays: String(initial.eventRetentionDays),
		auditRetentionDays: String(initial.auditRetentionDays),
	});
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [runOpen, setRunOpen] = useState(false);
	const [summary, setSummary] = useState<Summary | null>(null);

	const errors = {
		eventRetentionDays: problem("eventRetentionDays", raw.eventRetentionDays),
		auditRetentionDays: problem("auditRetentionDays", raw.auditRetentionDays),
	};
	const invalid = Boolean(errors.eventRetentionDays || errors.auditRetentionDays);
	const changed = (Object.keys(raw) as (keyof Values)[]).filter((key) => Number(raw[key]) !== saved[key]);
	const dirty = changed.length > 0;

	return (
		<div className="space-y-5">
			<form
				id={`${id}-form`}
				noValidate
				onSubmit={async (e) => {
					e.preventDefault();
					if (!dirty || invalid) return;
					setPending(true);
					setError(null);
					try {
						const next = {
							eventRetentionDays: Number(raw.eventRetentionDays),
							auditRetentionDays: Number(raw.auditRetentionDays),
						};
						await api("/organisation/settings", {
							method: "PATCH",
							json: Object.fromEntries(changed.map((key) => [key, next[key]])),
						});
						setSaved(next);
						toast.success("Retention periods saved");
						router.refresh();
					} catch (caught) {
						setError(errorMessage(caught));
					} finally {
						setPending(false);
					}
				}}
			>
				<Panel
					title="Retention periods"
					description="Saving a shorter period doesn't delete anything by itself. Older items are removed when the clean-up runs."
					footer={
						canEdit ? (
							<SaveActions
								dirty={dirty}
								pending={pending}
								disabled={invalid}
								onDiscard={() =>
									setRaw({
										eventRetentionDays: String(saved.eventRetentionDays),
										auditRetentionDays: String(saved.auditRetentionDays),
									})
								}
								form={`${id}-form`}
							/>
						) : undefined
					}
				>
					<fieldset disabled={!canEdit} className="grid gap-5 sm:grid-cols-2">
						<FieldShell
							label="Device check-in events"
							htmlFor={`${id}-events`}
							error={errors.eventRetentionDays}
							hint="The raw messages devices send for each check-in. Ones still waiting for review are never removed. 30 to 3,650 days."
						>
							<DaysInput
								id={`${id}-events`}
								value={raw.eventRetentionDays}
								invalid={Boolean(errors.eventRetentionDays)}
								onChange={(value) => setRaw((r) => ({ ...r, eventRetentionDays: value }))}
							/>
						</FieldShell>
						<FieldShell
							label="Audit log"
							htmlFor={`${id}-audit`}
							error={errors.auditRetentionDays}
							hint="Who changed what, and when. 90 to 3,650 days."
						>
							<DaysInput
								id={`${id}-audit`}
								value={raw.auditRetentionDays}
								invalid={Boolean(errors.auditRetentionDays)}
								onChange={(value) => setRaw((r) => ({ ...r, auditRetentionDays: value }))}
							/>
						</FieldShell>
					</fieldset>
					{error ? (
						<div className="mt-4">
							<FormAlert>{error}</FormAlert>
						</div>
					) : null}
				</Panel>
			</form>

			{canEdit ? (
				<Panel
					title="Apply now"
					description="Run the clean-up straight away with the saved periods. It also removes expired pairing and recovery codes and notifications older than 90 days."
				>
					<div className="space-y-3">
						<Button variant="outline" onClick={() => setRunOpen(true)} disabled={dirty}>
							Apply retention now
						</Button>
						{dirty ? <p className="text-muted-foreground text-xs">Save your changes first.</p> : null}
						{summary ? (
							<div role="status" className="rounded-md border px-3 py-2.5 text-sm">
								{summary.events + summary.audit + summary.codes + summary.notifications === 0 ? (
									<p>Nothing was old enough to remove.</p>
								) : (
									<>
										<p className="font-medium">Removed:</p>
										<ul className="text-muted-foreground tabular mt-1 list-disc space-y-0.5 pl-5">
											<li>{plural(summary.events, "device check-in event")}</li>
											<li>{plural(summary.audit, "audit log entry", "audit log entries")}</li>
											<li>{plural(summary.codes, "expired code")}</li>
											<li>{plural(summary.notifications, "old notification")}</li>
										</ul>
									</>
								)}
							</div>
						) : null}
					</div>
				</Panel>
			) : null}

			<ConfirmDialog
				open={runOpen}
				onOpenChange={setRunOpen}
				title="Apply retention now?"
				description={`Device check-in events older than ${saved.eventRetentionDays} days and audit entries older than ${saved.auditRetentionDays} days are deleted for good. Attendance records are not affected.`}
				confirmLabel="Apply now"
				destructive
				onConfirm={async () => {
					const result = await api<Summary>("/organisation/retention/run", { method: "POST" });
					setSummary(result);
					toast.success("Retention applied");
				}}
			/>
		</div>
	);
}

function DaysInput({
	id,
	value,
	invalid,
	onChange,
}: {
	id: string;
	value: string;
	invalid: boolean;
	onChange: (value: string) => void;
}) {
	return (
		<div className="flex items-center gap-2">
			<Input
				id={id}
				type="number"
				inputMode="numeric"
				min={1}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				aria-invalid={invalid || undefined}
				className="tabular w-28"
			/>
			<span className="text-muted-foreground text-sm">days</span>
		</div>
	);
}
