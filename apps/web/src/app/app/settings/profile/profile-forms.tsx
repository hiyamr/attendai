"use client";

import { PIN_MAX_LENGTH, validatePin } from "@attendai/shared/pin";
import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth-client";

import { Panel, SaveActions } from "../_components/settings-ui";

export function NameForm({ name, email }: { name: string; email: string }) {
	const router = useRouter();
	const [value, setValue] = useState(name);
	const [saved, setSaved] = useState(name);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const trimmed = value.trim();
	const dirty = trimmed !== saved;
	const invalid = trimmed.length === 0;

	return (
		<form
			id="profile-name"
			onSubmit={async (e) => {
				e.preventDefault();
				if (!dirty || invalid) return;
				setPending(true);
				setError(null);
				const result = await authClient.updateUser({ name: trimmed });
				setPending(false);
				if (result.error) {
					setError(result.error.message ?? "Your name could not be saved. Try again.");
					return;
				}
				setSaved(trimmed);
				setValue(trimmed);
				toast.success("Name saved");
				router.refresh();
			}}
		>
			<Panel
				title="Your details"
				footer={
					<SaveActions
						dirty={dirty}
						pending={pending}
						disabled={invalid}
						onDiscard={() => setValue(saved)}
						form="profile-name"
					/>
				}
			>
				<div className="grid max-w-md gap-4">
					<TextField
						label="Full name"
						value={value}
						onChange={(e) => setValue(e.target.value)}
						maxLength={100}
						autoComplete="name"
						error={invalid ? "Enter your name." : undefined}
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

export function KioskPinForm({ hasPin }: { hasPin: boolean }) {
	const router = useRouter();
	const [editing, setEditing] = useState(!hasPin);
	const [pin, setPin] = useState("");
	const [confirm, setConfirm] = useState("");
	const [errors, setErrors] = useState<{ pin?: string; confirm?: string; form?: string }>({});
	const [pending, setPending] = useState(false);
	const [removeOpen, setRemoveOpen] = useState(false);

	const showForm = editing || !hasPin;

	async function save(e: React.FormEvent) {
		e.preventDefault();
		const problem = validatePin(pin);
		if (problem) {
			setErrors({ pin: problem });
			return;
		}
		if (pin !== confirm) {
			setErrors({ confirm: "The two PINs don't match." });
			return;
		}
		setPending(true);
		setErrors({});
		try {
			await api("/me/kiosk-pin", { method: "PUT", json: { pin } });
			toast.success(hasPin ? "Kiosk PIN changed" : "Kiosk PIN set");
			setPin("");
			setConfirm("");
			setEditing(false);
			router.refresh();
		} catch (caught) {
			setErrors({ form: errorMessage(caught) });
		} finally {
			setPending(false);
		}
	}

	return (
		<Panel
			title="Kiosk staff PIN"
			description="Lets you unlock staff check-in on a kiosk when the internet is down. It can't be used for enrolling faces or changing device settings, which always need you signed in."
		>
			{showForm ? (
				<form onSubmit={save} className="space-y-4" noValidate>
					<div className="grid max-w-md gap-4 sm:grid-cols-2">
						<TextField
							label={hasPin ? "New PIN" : "PIN"}
							type="password"
							inputMode="numeric"
							autoComplete="new-password"
							maxLength={PIN_MAX_LENGTH}
							value={pin}
							onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
							error={errors.pin}
							hint="6 to 8 digits"
						/>
						<TextField
							label="Repeat PIN"
							type="password"
							inputMode="numeric"
							autoComplete="new-password"
							maxLength={PIN_MAX_LENGTH}
							value={confirm}
							onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))}
							error={errors.confirm}
						/>
					</div>
					<p className="text-muted-foreground text-xs">
						Avoid simple patterns like 123456. Paired devices pick up the new PIN at their next sync.
					</p>
					{errors.form ? <FormAlert>{errors.form}</FormAlert> : null}
					<div className="flex flex-wrap gap-2">
						<Button type="submit" disabled={pending || pin.length === 0}>
							{pending ? <Spinner /> : null}
							{hasPin ? "Change PIN" : "Set PIN"}
						</Button>
						{hasPin ? (
							<Button
								type="button"
								variant="ghost"
								onClick={() => {
									setEditing(false);
									setPin("");
									setConfirm("");
									setErrors({});
								}}
							>
								Cancel
							</Button>
						) : null}
					</div>
				</form>
			) : (
				<div className="flex flex-wrap items-center justify-between gap-3">
					<p className="text-sm">You have a kiosk PIN.</p>
					<div className="flex gap-2">
						<Button variant="outline" onClick={() => setEditing(true)}>
							Change PIN
						</Button>
						<Button variant="destructive-outline" onClick={() => setRemoveOpen(true)}>
							Remove PIN
						</Button>
					</div>
				</div>
			)}
			<ConfirmDialog
				open={removeOpen}
				onOpenChange={setRemoveOpen}
				title="Remove your kiosk PIN?"
				description="You won't be able to unlock staff check-in on a kiosk while it is offline. Devices drop the PIN at their next sync."
				confirmLabel="Remove PIN"
				destructive
				onConfirm={async () => {
					await api("/me/kiosk-pin", { method: "DELETE" });
					toast.success("Kiosk PIN removed");
					setEditing(true);
					router.refresh();
				}}
			/>
		</Panel>
	);
}
