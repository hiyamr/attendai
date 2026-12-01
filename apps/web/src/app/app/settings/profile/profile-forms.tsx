"use client";

import { PASSPHRASE_MAX_LENGTH, PASSPHRASE_MIN_LENGTH, validateKioskPassphrase } from "@attendai/shared/pin";
import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

import { Panel, SaveActions } from "../_components/settings-ui";

const nameSchema = z.object({ name: z.string().trim().min(1, "Enter your name.").max(100) });

export function NameForm({ name, email }: { name: string; email: string }) {
	const router = useRouter();
	const [saved, setSaved] = useState(name);
	const [error, setError] = useState<string | null>(null);
	const form = useForm<z.infer<typeof nameSchema>>({
		resolver: zodResolver(nameSchema),
		mode: "onChange",
		defaultValues: { name },
	});
	const value = useWatch({ control: form.control, name: "name" });
	const { errors, isSubmitting: pending } = form.formState;
	const dirty = value.trim() !== saved;
	const invalid = Boolean(errors.name);

	return (
		<form
			id="profile-name"
			onSubmit={form.handleSubmit(async (values) => {
				if (!dirty) return;
				setError(null);
				const result = await authClient.updateUser({ name: values.name });
				if (result.error) {
					setError(result.error.message ?? "Your name could not be saved. Try again.");
					return;
				}
				setSaved(values.name);
				form.reset(values);
				toast.success("Name saved");
				router.refresh();
			})}
		>
			<Panel
				title="Your details"
				footer={
					<SaveActions
						dirty={dirty}
						pending={pending}
						disabled={invalid}
						onDiscard={() => form.reset({ name: saved })}
						form="profile-name"
					/>
				}
			>
				<div className="grid max-w-md gap-4">
					<TextField
						label="Full name"
						maxLength={100}
						autoComplete="name"
						error={errors.name?.message}
						{...form.register("name")}
					/>
					<TextField
						label="Email"
						type="email"
						value={email}
						readOnly
						disabled
						hint="You can't change your email address in this version. Ask an owner to invite your new address if you need to switch."
					/>
				</div>
				{error ? (
					<div className="mt-4">
						<FormAlert>{error}</FormAlert>
					</div>
				) : null}
			</Panel>
		</form>
	);
}

const passphraseSchema = z
	.object({
		passphrase: z.string().superRefine((value, ctx) => {
			const problem = validateKioskPassphrase(value);
			if (problem) ctx.addIssue({ code: "custom", message: problem });
		}),
		confirm: z.string(),
	})
	.refine((v) => v.passphrase === v.confirm, {
		path: ["confirm"],
		message: "The two passphrases don't match.",
	});

export function KioskPassphraseForm({
	hasPassphrase,
	staffCode,
}: {
	hasPassphrase: boolean;
	staffCode: string;
}) {
	const router = useRouter();
	const [editing, setEditing] = useState(!hasPassphrase);
	const [formError, setFormError] = useState<string | null>(null);
	const [removeOpen, setRemoveOpen] = useState(false);
	const form = useForm<z.infer<typeof passphraseSchema>>({
		resolver: zodResolver(passphraseSchema),
		defaultValues: { passphrase: "", confirm: "" },
	});
	const passphrase = useWatch({ control: form.control, name: "passphrase" });
	const { errors, isSubmitting: pending } = form.formState;

	const showForm = editing || !hasPassphrase;

	const save = form.handleSubmit(async (values) => {
		setFormError(null);
		try {
			await api("/me/kiosk-passphrase", { method: "PUT", json: { passphrase: values.passphrase } });
			toast.success(hasPassphrase ? "Kiosk passphrase changed" : "Kiosk passphrase set");
			form.reset();
			setEditing(false);
			router.refresh();
		} catch (caught) {
			setFormError(errorMessage(caught));
		}
	});

	return (
		<Panel
			title="Kiosk passphrase"
			description="Your own passphrase for the staff tools on a kiosk. Each person has their own, so the kiosk records who checked students in, enrolled a face or changed a setting. It works without the internet too."
		>
			<StaffIdRow staffCode={staffCode} />
			{showForm ? (
				<form onSubmit={save} className="space-y-4" noValidate>
					<div className="grid max-w-xl gap-4 sm:grid-cols-2">
						<TextField
							label={hasPassphrase ? "New passphrase" : "Passphrase"}
							type="password"
							autoComplete="new-password"
							maxLength={PASSPHRASE_MAX_LENGTH}
							error={errors.passphrase?.message}
							{...form.register("passphrase")}
							hint={`At least ${PASSPHRASE_MIN_LENGTH} characters. A few words together works well.`}
						/>
						<TextField
							label="Repeat passphrase"
							type="password"
							autoComplete="new-password"
							maxLength={PASSPHRASE_MAX_LENGTH}
							error={errors.confirm?.message}
							{...form.register("confirm")}
						/>
					</div>
					<p className="text-muted-foreground text-xs">
						Don&apos;t share it. Paired devices pick up a new passphrase straight away when you next open the
						staff tools, or at their next sync.
					</p>
					{formError ? <FormAlert>{formError}</FormAlert> : null}
					<div className="flex flex-wrap gap-2">
						<Button type="submit" disabled={pending || passphrase.length === 0}>
							{pending ? <Spinner /> : null}
							{hasPassphrase ? "Change passphrase" : "Set passphrase"}
						</Button>
						{hasPassphrase ? (
							<Button
								type="button"
								variant="ghost"
								onClick={() => {
									setEditing(false);
									form.reset();
									setFormError(null);
								}}
							>
								Cancel
							</Button>
						) : null}
					</div>
				</form>
			) : (
				<div className="space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<p className="text-sm">You have a kiosk passphrase.</p>
						<div className="flex gap-2">
							<Button variant="outline" onClick={() => setEditing(true)}>
								Change passphrase
							</Button>
							<Button variant="destructive-outline" onClick={() => setRemoveOpen(true)}>
								Remove
							</Button>
						</div>
					</div>
				</div>
			)}
			<ConfirmDialog
				open={removeOpen}
				onOpenChange={setRemoveOpen}
				title="Remove your kiosk passphrase?"
				description="You won't be able to open the staff tools on a kiosk until you set a new one. Devices drop it at their next sync."
				confirmLabel="Remove passphrase"
				destructive
				onConfirm={async () => {
					await api("/me/kiosk-passphrase", { method: "DELETE" });
					toast.success("Kiosk passphrase removed");
					setEditing(true);
					router.refresh();
				}}
			/>
		</Panel>
	);
}

/** The ID a staff member types at the kiosk with their passphrase. It's assigned once and can't be changed. */
function StaffIdRow({ staffCode }: { staffCode: string }) {
	return (
		<p className="mb-4 rounded-md border px-3 py-2.5 text-sm">
			Your staff ID is <span className="tabular font-mono text-base font-semibold">{staffCode}</span>. Type it
			with your passphrase to open the staff tools on a kiosk.
		</p>
	);
}
