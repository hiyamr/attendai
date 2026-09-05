"use client";

import { Button } from "@attendai/ui/components/button";
import { AlertTriangle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FieldShell, TimezoneSelect } from "@/components/app/form-controls";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

import { Panel, SaveActions } from "../_components/settings-ui";

export function OrganisationForm({
	organizationId,
	name,
	timezone,
	canEdit,
}: {
	organizationId: string;
	name: string;
	timezone: string;
	canEdit: boolean;
}) {
	const router = useRouter();
	const tzId = useId();
	const [saved, setSaved] = useState({ name, timezone });
	const [values, setValues] = useState({ name, timezone });
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const trimmed = values.name.trim();
	const nameChanged = trimmed !== saved.name;
	const tzChanged = values.timezone !== saved.timezone;
	const dirty = nameChanged || tzChanged;
	const invalid = trimmed.length === 0;

	return (
		<form
			id="organisation-form"
			onSubmit={async (e) => {
				e.preventDefault();
				if (!dirty || invalid || !canEdit) return;
				setPending(true);
				setError(null);
				try {
					if (nameChanged) {
						const result = await authClient.organization.update({ organizationId, data: { name: trimmed } });
						if (result.error) throw new Error(result.error.message ?? "The name could not be saved.");
					}
					if (tzChanged) {
						await api("/organisation/settings", { method: "PATCH", json: { timezone: values.timezone } });
					}
					setSaved({ name: trimmed, timezone: values.timezone });
					setValues({ name: trimmed, timezone: values.timezone });
					toast.success("Organisation saved");
					router.refresh();
				} catch (caught) {
					setError(errorMessage(caught));
				} finally {
					setPending(false);
				}
			}}
		>
			<Panel
				title="Details"
				footer={
					canEdit ? (
						<SaveActions
							dirty={dirty}
							pending={pending}
							disabled={invalid}
							onDiscard={() => setValues(saved)}
							form="organisation-form"
						/>
					) : undefined
				}
			>
				<fieldset disabled={!canEdit} className="grid max-w-md gap-4">
					<TextField
						label="Organisation name"
						value={values.name}
						maxLength={100}
						onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
						error={invalid ? "Enter a name for your organisation." : undefined}
						autoComplete="organization"
					/>
					<FieldShell
						label="Time zone"
						htmlFor={tzId}
						hint="Session times, lateness and reports all use this time zone."
					>
						<TimezoneSelect
							id={tzId}
							value={values.timezone}
							onChange={(timezone) => setValues((v) => ({ ...v, timezone }))}
						/>
					</FieldShell>
					{tzChanged ? (
						<p className="border-late/30 bg-late-soft flex items-start gap-2 rounded-md border px-3 py-2.5 text-sm">
							<AlertTriangle className="text-late mt-0.5 size-4 shrink-0" aria-hidden />
							<span>
								This changes how times are shown and applies to sessions and timetables you create from now
								on. Existing sessions and recurring timetables keep the time zone they were set up with.
							</span>
						</p>
					) : null}
				</fieldset>
				{error ? (
					<div className="mt-4">
						<FormAlert>{error}</FormAlert>
					</div>
				) : null}
			</Panel>
		</form>
	);
}

export function DeleteOrganisation({
	organizationId,
	name,
	otherOrganisationId,
}: {
	organizationId: string;
	name: string;
	otherOrganisationId: string | null;
}) {
	const [open, setOpen] = useState(false);

	return (
		<Panel
			tone="danger"
			title="Delete organisation"
			description="Deletes every student, group, session, attendance record and device pairing in this organisation. Members lose access. This can't be undone."
		>
			<Button variant="destructive-outline" onClick={() => setOpen(true)}>
				Delete organisation
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`Delete ${name}?`}
				description="All of its data is removed for good, and paired devices stop working. Download anything you need from Data export first."
				confirmLabel="Delete organisation"
				destructive
				typeToConfirm={name}
				onConfirm={async () => {
					const result = await authClient.organization.delete({ organizationId });
					if (result.error) throw new Error(result.error.message ?? "The organisation could not be deleted.");
					if (otherOrganisationId) {
						await authClient.organization.setActive({ organizationId: otherOrganisationId });
					}
					window.location.assign(otherOrganisationId ? "/app" : "/onboarding");
				}}
			/>
		</Panel>
	);
}
