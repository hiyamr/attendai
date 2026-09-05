"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ToggleRow } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { type EmailDeliveryMode, EmailDeliveryNote, Panel, SaveActions } from "../_components/settings-ui";

type Prefs = {
	emailReviewQueue: boolean;
	emailDeviceChanges: boolean;
	inAppReviewQueue: boolean;
	inAppDeviceChanges: boolean;
	inAppMemberChanges: boolean;
};

export function NotificationsForm({ initial, delivery }: { initial: Prefs; delivery: EmailDeliveryMode }) {
	const [saved, setSaved] = useState(initial);
	const [values, setValues] = useState(initial);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const changed = (Object.keys(values) as (keyof Prefs)[]).filter((key) => values[key] !== saved[key]);
	const dirty = changed.length > 0;
	const emailOff = delivery === "unavailable";

	const row = (key: keyof Prefs, disabled = false) => ({
		checked: disabled ? false : values[key],
		onCheckedChange: (value: boolean) => setValues((v) => ({ ...v, [key]: value })),
		disabled,
	});

	return (
		<form
			id="notifications-form"
			className="space-y-5"
			onSubmit={async (e) => {
				e.preventDefault();
				if (!dirty) return;
				setPending(true);
				setError(null);
				try {
					await api("/me/preferences", {
						method: "PATCH",
						json: Object.fromEntries(changed.map((key) => [key, values[key]])),
					});
					setSaved(values);
					toast.success("Notification settings saved");
				} catch (caught) {
					setError(errorMessage(caught));
				} finally {
					setPending(false);
				}
			}}
		>
			<Panel title="In the app" description="Shown under the bell at the top of the page.">
				<div className="-my-3 divide-y">
					<ToggleRow
						title="Check-ins that need review"
						description="When check-ins can't be applied automatically, including ones recovered from a revoked device."
						{...row("inAppReviewQueue")}
					/>
					<ToggleRow
						title="Device changes"
						description="When a device is paired or revoked."
						{...row("inAppDeviceChanges")}
					/>
					<ToggleRow
						title="Member changes"
						description="When someone is invited, removed or given a different role."
						{...row("inAppMemberChanges")}
					/>
				</div>
			</Panel>

			<Panel
				title="By email"
				description={emailOff ? "Unavailable on this server." : "Sent to the address on your profile."}
			>
				<div className="space-y-3">
					<EmailDeliveryNote delivery={delivery} subject="notification emails" />
					<div className="-my-3 divide-y">
						<ToggleRow
							title="Check-ins that need review"
							description="An email for each batch of check-ins waiting in the review queue."
							{...row("emailReviewQueue", emailOff)}
						/>
						<ToggleRow
							title="Device changes"
							description="An email when a device is paired or revoked."
							{...row("emailDeviceChanges", emailOff)}
						/>
					</div>
				</div>
			</Panel>

			{error ? <FormAlert>{error}</FormAlert> : null}

			<div className="flex flex-wrap items-center justify-end gap-2">
				<SaveActions
					dirty={dirty}
					pending={pending}
					onDiscard={() => setValues(saved)}
					form="notifications-form"
				/>
			</div>
		</form>
	);
}
