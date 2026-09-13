"use client";

import { validatePin } from "@attendai/shared/pin";
import { Button } from "@attendai/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@attendai/ui/components/dialog";
import { Spinner } from "@attendai/ui/components/spinner";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

export function PinDialog({
	open,
	onOpenChange,
	studentId,
	name,
	hasPin,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	studentId: string;
	name: string;
	hasPin: boolean;
}) {
	const router = useRouter();
	const [pin, setPin] = useState("");
	const [repeat, setRepeat] = useState("");
	const [errors, setErrors] = useState<{ pin?: string; repeat?: string }>({});
	const [failure, setFailure] = useState<string | null>(null);
	const [pending, setPending] = useState(false);

	function reset(next: boolean) {
		if (!next) {
			setPin("");
			setRepeat("");
			setErrors({});
			setFailure(null);
		}
		onOpenChange(next);
	}

	return (
		<Dialog open={open} onOpenChange={reset}>
			<DialogContent className="sm:max-w-md">
				<form
					noValidate
					className="grid gap-4"
					onSubmit={async (event) => {
						event.preventDefault();
						const problem = validatePin(pin);
						const next = {
							pin: problem ?? undefined,
							repeat: !problem && pin !== repeat ? "The two PINs do not match." : undefined,
						};
						setErrors(next);
						if (next.pin || next.repeat) return;
						setPending(true);
						setFailure(null);
						try {
							await api(`/students/${studentId}/pin`, { method: "PUT", json: { pin } });
							toast.success(`PIN saved. Give it to ${name} in person.`);
							reset(false);
							router.refresh();
						} catch (caught) {
							setFailure(errorMessage(caught));
						} finally {
							setPending(false);
						}
					}}
				>
					<DialogHeader>
						<DialogTitle>{hasPin ? `Reset PIN for ${name}` : `Set a PIN for ${name}`}</DialogTitle>
						<DialogDescription>
							They type this at the kiosk to check in. Use 6 to 8 digits, and avoid repeats or runs such as
							123456.{hasPin ? " The old PIN stops working once devices sync." : ""}
						</DialogDescription>
					</DialogHeader>
					{failure ? <FormAlert>{failure}</FormAlert> : null}
					<TextField
						label="New PIN"
						type="password"
						inputMode="numeric"
						autoComplete="off"
						maxLength={8}
						value={pin}
						onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
						error={errors.pin}
					/>
					<TextField
						label="Type it again"
						type="password"
						inputMode="numeric"
						autoComplete="off"
						maxLength={8}
						value={repeat}
						onChange={(e) => setRepeat(e.target.value.replace(/\D/g, ""))}
						error={errors.repeat}
					/>
					<DialogFooter>
						<Button type="button" variant="ghost" onClick={() => reset(false)} disabled={pending}>
							Cancel
						</Button>
						<Button type="submit" disabled={pending}>
							{pending ? <Spinner /> : null}
							Save PIN
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
