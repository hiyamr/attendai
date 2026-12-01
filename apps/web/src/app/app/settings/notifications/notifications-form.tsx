"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ToggleRow } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { type EmailDeliveryMode, EmailDeliveryNote, Panel, SaveActions } from "../_components/settings-ui";

const schema = z.object({
	emailReviewQueue: z.boolean(),
	emailDeviceChanges: z.boolean(),
	inAppReviewQueue: z.boolean(),
	inAppDeviceChanges: z.boolean(),
	inAppMemberChanges: z.boolean(),
});
type Prefs = z.infer<typeof schema>;

export function NotificationsForm({ initial, delivery }: { initial: Prefs; delivery: EmailDeliveryMode }) {
	const [error, setError] = useState<string | null>(null);
	const form = useForm<Prefs>({ resolver: zodResolver(schema), defaultValues: initial });
	const values = useWatch({ control: form.control }) as Prefs;
	const { isDirty: dirty, isSubmitting: pending, dirtyFields } = form.formState;
	const emailOff = delivery === "unavailable";

	const row = (key: keyof Prefs, disabled = false) => ({
		checked: disabled ? false : values[key],
		onCheckedChange: (value: boolean) => form.setValue(key, value, { shouldDirty: true }),
		disabled,
	});

	return (
		<form
			id="notifications-form"
			className="space-y-5"
			onSubmit={form.handleSubmit(async (next) => {
				if (!dirty) return;
				setError(null);
				try {
					await api("/me/preferences", {
						method: "PATCH",
						json: Object.fromEntries(Object.keys(dirtyFields).map((key) => [key, next[key as keyof Prefs]])),
					});
					form.reset(next);
					toast.success("Notification settings saved");
				} catch (caught) {
					setError(errorMessage(caught));
				}
			})}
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
					onDiscard={() => form.reset()}
					form="notifications-form"
				/>
			</div>
		</form>
	);
}
