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
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FormAlert, TextField } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

// One message at a time, as before: the match check only runs once the PIN itself is acceptable.
const schema = z.object({ pin: z.string(), repeat: z.string() }).superRefine(({ pin, repeat }, ctx) => {
	const problem = validatePin(pin);
	if (problem) ctx.addIssue({ code: "custom", path: ["pin"], message: problem });
	else if (pin !== repeat)
		ctx.addIssue({ code: "custom", path: ["repeat"], message: "The two PINs do not match." });
});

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
	const [failure, setFailure] = useState<string | null>(null);
	const form = useForm<z.infer<typeof schema>>({
		resolver: zodResolver(schema),
		defaultValues: { pin: "", repeat: "" },
	});
	const { errors, isSubmitting: pending } = form.formState;

	function reset(next: boolean) {
		if (!next) {
			form.reset();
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
					onSubmit={form.handleSubmit(async ({ pin }) => {
						setFailure(null);
						try {
							await api(`/students/${studentId}/pin`, { method: "PUT", json: { pin } });
							toast.success(`PIN saved. Give it to ${name} in person.`);
							reset(false);
							router.refresh();
						} catch (caught) {
							setFailure(errorMessage(caught));
						}
					})}
				>
					<DialogHeader>
						<DialogTitle>{hasPin ? `Reset PIN for ${name}` : `Set a PIN for ${name}`}</DialogTitle>
						<DialogDescription>
							They type this at the kiosk to check in. Use 6 to 8 digits, and avoid repeats or runs such as
							123456.{hasPin ? " The old PIN stops working once devices sync." : ""}
						</DialogDescription>
					</DialogHeader>
					{failure ? <FormAlert>{failure}</FormAlert> : null}
					<Controller
						control={form.control}
						name="pin"
						render={({ field }) => (
							<TextField
								label="New PIN"
								type="password"
								inputMode="numeric"
								autoComplete="off"
								maxLength={8}
								{...field}
								onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ""))}
								error={errors.pin?.message}
							/>
						)}
					/>
					<Controller
						control={form.control}
						name="repeat"
						render={({ field }) => (
							<TextField
								label="Type it again"
								type="password"
								inputMode="numeric"
								autoComplete="off"
								maxLength={8}
								{...field}
								onChange={(e) => field.onChange(e.target.value.replace(/\D/g, ""))}
								error={errors.repeat?.message}
							/>
						)}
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
