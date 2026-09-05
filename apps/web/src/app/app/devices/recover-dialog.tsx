"use client";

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
import { Copy } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";

import { CodeDisplay, type DeviceRow, formatCountdown, StepList, useNow } from "./shared";

export function RecoverDialog({
	device,
	onOpenChange,
}: {
	device: DeviceRow | null;
	onOpenChange: (open: boolean) => void;
}) {
	const [issued, setIssued] = useState<{ code: string; expiresAt: string } | null>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const now = useNow(device !== null && issued !== null);
	const remaining = issued ? new Date(issued.expiresAt).getTime() - now : 0;
	const expired = issued !== null && remaining <= 0;

	useEffect(() => {
		if (device === null) {
			setIssued(null);
			setError(null);
		}
	}, [device]);

	async function create() {
		if (!device) return;
		setPending(true);
		setError(null);
		try {
			setIssued(await api(`/devices/${device.id}/recovery-codes`, { method: "POST" }));
		} catch (caught) {
			setError(errorMessage(caught));
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={device !== null} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="text-base font-semibold">Recover check-ins from {device?.name}</DialogTitle>
					<DialogDescription>
						{device && device.quarantinedCount > 0
							? `The device last reported ${plural(device.quarantinedCount, "check-in")} in quarantine.`
							: "The device has not reported any check-ins in quarantine, but it may have recorded some since it last connected."}{" "}
						A recovery code lets it send them to you.
					</DialogDescription>
				</DialogHeader>

				{issued ? (
					<div className="space-y-2">
						<CodeDisplay code={issued.code} expired={expired} />
						<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
							{expired ? (
								<span className="text-destructive font-medium">This code has expired.</span>
							) : (
								<span className="text-muted-foreground">
									Works once. Expires in{" "}
									<span className="text-foreground tabular font-medium" aria-hidden>
										{formatCountdown(remaining)}
									</span>
									<span className="sr-only">
										{" "}
										at {new Date(issued.expiresAt).toLocaleTimeString("en-GB", { timeStyle: "short" })}
									</span>
								</span>
							)}
							{expired ? (
								<Button size="sm" variant="outline" onClick={() => void create()} disabled={pending}>
									{pending ? <Spinner /> : null}
									Create a new code
								</Button>
							) : (
								<Button
									size="sm"
									variant="ghost"
									onClick={() => {
										void navigator.clipboard.writeText(issued.code).then(
											() => toast.success("Recovery code copied"),
											() => toast.error("Could not copy. Select the code and copy it by hand."),
										);
									}}
								>
									<Copy />
									Copy code
								</Button>
							)}
						</div>
					</div>
				) : null}

				<StepList
					steps={[
						<p key="1">
							On the revoked device, make sure the local service is running and open{" "}
							<Link
								href="/kiosk"
								target="_blank"
								className="text-primary font-medium underline-offset-4 hover:underline"
							>
								/kiosk
							</Link>
							. It shows that the device was revoked.
						</p>,
						<p key="2">Choose Recover check-ins and enter the recovery code.</p>,
						<p key="3">
							The check-ins arrive in the{" "}
							<Link
								href="/app/attendance/review"
								className="text-primary font-medium underline-offset-4 hover:underline"
							>
								review queue
							</Link>
							, where you accept or reject each one. The device deletes its copy once they have arrived.
						</p>,
					]}
				/>

				{error ? <FormAlert>{error}</FormAlert> : null}

				<DialogFooter>
					{issued ? (
						<Button onClick={() => onOpenChange(false)}>Close</Button>
					) : (
						<>
							<Button variant="outline" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button onClick={() => void create()} disabled={pending}>
								{pending ? <Spinner /> : null}
								Create recovery code
							</Button>
						</>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
