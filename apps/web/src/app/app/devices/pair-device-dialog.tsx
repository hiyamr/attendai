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
import { Input } from "@attendai/ui/components/input";
import { Spinner } from "@attendai/ui/components/spinner";
import { CheckCircle2, Copy } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { AutoRefresh } from "@/components/app/auto-refresh";
import { FieldShell } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import {
	CodeDisplay,
	type DeviceRow,
	formatCountdown,
	GroupChecklist,
	type GroupOption,
	StepList,
	useNow,
} from "./shared";

type Issued = { code: string; expiresAt: string; knownIds: string[] };

export function PairDeviceDialog({
	open,
	onOpenChange,
	groups,
	devices,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	groups: GroupOption[];
	devices: DeviceRow[];
}) {
	const nameId = useId();
	const [name, setName] = useState("");
	const [groupIds, setGroupIds] = useState<string[]>(() => groups.map((g) => g.id));
	const [issued, setIssued] = useState<Issued | null>(null);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const now = useNow(open && issued !== null);

	const paired = issued ? devices.find((d) => !issued.knownIds.includes(d.id)) : undefined;
	const remaining = issued ? new Date(issued.expiresAt).getTime() - now : 0;
	const expired = issued !== null && remaining <= 0;
	const noGroups = groups.length > 0 && groupIds.length === 0;

	useEffect(() => {
		if (!open) {
			setName("");
			setGroupIds(groups.map((g) => g.id));
			setIssued(null);
			setError(null);
		}
	}, [open, groups]);

	async function generate() {
		if (noGroups) return;
		setPending(true);
		setError(null);
		try {
			const result = await api<{ code: string; expiresAt: string }>("/devices/pairing-codes", {
				method: "POST",
				json: { deviceName: name.trim() || undefined, groupIds },
			});
			setIssued({ ...result, knownIds: devices.map((d) => d.id) });
		} catch (caught) {
			setError(errorMessage(caught));
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
				<AutoRefresh intervalMs={5000} enabled={open && issued !== null && !expired && !paired} />
				<DialogHeader>
					<DialogTitle className="text-base font-semibold">Pair a device</DialogTitle>
					<DialogDescription>
						{issued
							? "Enter this code on the device you want to pair. It works once."
							: "Pairing connects a laptop or tablet to your organisation so it can take check-ins."}
					</DialogDescription>
				</DialogHeader>

				{paired ? (
					<div
						role="status"
						className="border-present/30 bg-present-soft flex items-start gap-3 rounded-lg border p-4"
					>
						<CheckCircle2 className="text-present mt-0.5 size-5 shrink-0" aria-hidden />
						<div className="space-y-1 text-sm">
							<p className="font-medium">{paired.name} is paired</p>
							<p className="text-muted-foreground">
								It will download today's sessions and students in the next minute or so.
							</p>
						</div>
					</div>
				) : issued ? (
					<div className="space-y-5">
						<div className="space-y-2">
							<CodeDisplay code={issued.code} expired={expired} />
							<div className="flex flex-wrap items-center justify-between gap-2 text-sm">
								{expired ? (
									<span className="text-destructive font-medium">This code has expired.</span>
								) : (
									<span className="text-muted-foreground">
										Expires in{" "}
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
									<Button size="sm" variant="outline" onClick={() => void generate()} disabled={pending}>
										{pending ? <Spinner /> : null}
										Generate a new code
									</Button>
								) : (
									<Button
										size="sm"
										variant="ghost"
										onClick={() => {
											void navigator.clipboard.writeText(issued.code).then(
												() => toast.success("Pairing code copied"),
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
						<StepList
							steps={[
								<div key="1" className="space-y-1.5">
									<p>On the device, start the local service from the project folder:</p>
									<code className="bg-muted block rounded-md border px-3 py-2 text-[0.8125rem]">
										pnpm dev:vision
									</code>
								</div>,
								<p key="2">
									Open{" "}
									<Link
										href="/kiosk"
										target="_blank"
										className="text-primary font-medium underline-offset-4 hover:underline"
									>
										/kiosk
									</Link>{" "}
									in the browser on that device.
								</p>,
								<p key="3">
									Enter the code and choose a device passphrase. Keep the passphrase somewhere safe, because
									staff need it to start the kiosk. The staff tools use each person&apos;s own kiosk
									passphrase, which they set in Settings, then Profile.
								</p>,
							]}
						/>
						{!expired ? (
							<p className="text-muted-foreground text-xs">This window updates when the device connects.</p>
						) : null}
					</div>
				) : (
					<form
						id={`${nameId}-form`}
						className="space-y-4"
						onSubmit={(e) => {
							e.preventDefault();
							void generate();
						}}
					>
						<FieldShell
							label="Device name (optional)"
							htmlFor={nameId}
							hint="You can name it on the device instead, for example Front desk laptop."
						>
							<Input
								id={nameId}
								value={name}
								maxLength={80}
								onChange={(e) => setName(e.target.value)}
								autoComplete="off"
							/>
						</FieldShell>
						<GroupChecklist groups={groups} value={groupIds} onChange={setGroupIds} />
						{noGroups ? (
							<p role="alert" className="text-destructive text-sm">
								Choose at least one group.
							</p>
						) : null}
					</form>
				)}

				{error ? <FormAlert>{error}</FormAlert> : null}

				<DialogFooter>
					{issued ? (
						<Button onClick={() => onOpenChange(false)}>{paired ? "Done" : "Close"}</Button>
					) : (
						<>
							<Button variant="outline" onClick={() => onOpenChange(false)}>
								Cancel
							</Button>
							<Button type="submit" form={`${nameId}-form`} disabled={pending || noGroups}>
								{pending ? <Spinner /> : null}
								Generate pairing code
							</Button>
						</>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
