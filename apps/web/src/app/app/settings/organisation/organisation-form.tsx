"use client";

import { Button } from "@attendai/ui/components/button";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FieldShell, TimezoneSelect } from "@/components/app/form-controls";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

import { Panel, SaveActions } from "../_components/settings-ui";

const schema = z.object({
	name: z.string().trim().min(1, "Enter a name for your organisation.").max(100),
	timezone: z.string(),
});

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
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		mode: "onChange",
		defaultValues: saved,
	});
	const values = useWatch({ control: form.control }) as z.infer<typeof schema>;
	const { errors, isSubmitting: pending } = form.formState;
	const trimmed = values.name.trim();
	const nameChanged = trimmed !== saved.name;
	const tzChanged = values.timezone !== saved.timezone;
	const dirty = nameChanged || tzChanged;
	const invalid = Boolean(errors.name);

	return (
		<form
			id="organisation-form"
			onSubmit={form.handleSubmit(async () => {
				if (!dirty || !canEdit) return;
				setError(null);
				try {
					if (nameChanged) {
						const result = await authClient.organization.update({ organizationId, data: { name: trimmed } });
						if (result.error) throw new Error(result.error.message ?? "The name could not be saved.");
					}
					if (tzChanged) {
						await api("/organisation/settings", { method: "PATCH", json: { timezone: values.timezone } });
					}
					const next = { name: trimmed, timezone: values.timezone };
					setSaved(next);
					form.reset(next);
					toast.success("Organisation saved");
					router.refresh();
				} catch (caught) {
					setError(errorMessage(caught));
				}
			})}
		>
			<Panel
				title="Details"
				footer={
					canEdit ? (
						<SaveActions
							dirty={dirty}
							pending={pending}
							disabled={invalid}
							onDiscard={() => form.reset(saved)}
							form="organisation-form"
						/>
					) : undefined
				}
			>
				<fieldset disabled={!canEdit} className="grid max-w-md gap-4">
					<TextField
						label="Organisation name"
						maxLength={100}
						error={errors.name?.message}
						autoComplete="organization"
						{...form.register("name")}
					/>
					<FieldShell
						label="Time zone"
						htmlFor={tzId}
						hint="Session times, lateness and reports all use this time zone."
					>
						<Controller
							control={form.control}
							name="timezone"
							render={({ field }) => (
								<TimezoneSelect id={tzId} value={field.value} onChange={field.onChange} />
							)}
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
