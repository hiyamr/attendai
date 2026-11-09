"use client";

import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
import { Label } from "@attendai/ui/components/label";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { api } from "@/lib/api";

/** Turning sharing on needs the impact assessment ticked; turning it off says what gets deleted. */
export function FaceSharingSwitch({ enabled, available }: { enabled: boolean; available: boolean }) {
	const router = useRouter();
	const checkboxId = useId();
	const [open, setOpen] = useState(false);
	const [assessed, setAssessed] = useState(false);

	async function apply(next: boolean) {
		await api("/organisation/face-sharing", {
			method: "PUT",
			json: next ? { enabled: true, assessmentConfirmed: true } : { enabled: false },
		});
		toast.success(next ? "Sharing between kiosks is on" : "Sharing between kiosks is off");
		router.refresh();
	}

	return (
		<>
			<Button
				variant={enabled ? "outline" : "default"}
				disabled={!available && !enabled}
				onClick={() => {
					setAssessed(false);
					setOpen(true);
				}}
			>
				{enabled ? "Turn off sharing" : "Turn on sharing"}
			</Button>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={enabled ? "Stop sharing face templates?" : "Share face templates between kiosks?"}
				description={
					enabled
						? "The shared copies are deleted from the server now. Kiosks delete templates they received from other kiosks at their next sync. Templates a kiosk enrolled itself stay on that kiosk."
						: "Students who agree can enrol once and check in at any kiosk you approve. Each template is encrypted on the kiosk that enrolled it, and only approved kiosks can open it."
				}
				confirmLabel={enabled ? "Turn off and delete shared copies" : "Turn on sharing"}
				destructive={enabled}
				confirmDisabled={!enabled && !assessed}
				onConfirm={() => apply(!enabled)}
			>
				{enabled ? null : (
					<div className="flex items-start gap-3 rounded-md border p-3">
						<Checkbox
							id={checkboxId}
							checked={assessed}
							onCheckedChange={(next) => setAssessed(Boolean(next))}
							className="mt-0.5"
						/>
						<Label htmlFor={checkboxId} className="text-sm leading-snug font-normal">
							Our data protection impact assessment covers keeping students&apos; face templates on more than
							one kiosk, and our privacy information tells students about it.
						</Label>
					</div>
				)}
			</ConfirmDialog>
		</>
	);
}
