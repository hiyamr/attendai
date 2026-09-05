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
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { FieldShell } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { type DeviceRow, GroupChecklist, type GroupOption } from "./shared";

const MAX_HOURS = 14 * 24;

function sameSet(a: string[], b: string[]) {
	return a.length === b.length && a.every((value) => b.includes(value));
}

export function EditDeviceDialog({
	device,
	groups,
	defaultOfflineHours,
	onOpenChange,
}: {
	device: DeviceRow | null;
	groups: GroupOption[];
	defaultOfflineHours: number;
	onOpenChange: (open: boolean) => void;
}) {
	const router = useRouter();
	const id = useId();
	const [name, setName] = useState("");
	const [groupIds, setGroupIds] = useState<string[]>([]);
	const [hours, setHours] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (!device) return;
		setName(device.name);
		setGroupIds(device.groups.map((g) => g.id));
		setHours(device.offlineGrantHours === null ? "" : String(device.offlineGrantHours));
		setError(null);
	}, [device]);

	if (!device) return <Dialog open={false} />;

	const originalGroups = device.groups.map((g) => g.id);
	const trimmedName = name.trim();
	const parsedHours = hours.trim() === "" ? null : Number(hours);
	const hoursInvalid =
		parsedHours !== null && (!Number.isInteger(parsedHours) || parsedHours < 1 || parsedHours > MAX_HOURS);
	const nameChanged = trimmedName !== device.name;
	const groupsChanged = !sameSet(groupIds, originalGroups);
	const hoursChanged = parsedHours !== device.offlineGrantHours;
	const dirty = nameChanged || groupsChanged || hoursChanged;
	const invalid = trimmedName.length === 0 || hoursInvalid;

	async function save() {
		if (!device || invalid || !dirty) return;
		setPending(true);
		setError(null);
		try {
			await api(`/devices/${device.id}`, {
				method: "PATCH",
				json: {
					...(nameChanged && { name: trimmedName }),
					...(groupsChanged && { groupIds }),
					...(hoursChanged && { offlineGrantHours: parsedHours }),
				},
			});
			toast.success("Device updated");
			onOpenChange(false);
			router.refresh();
		} catch (caught) {
			setError(errorMessage(caught));
		} finally {
			setPending(false);
		}
	}

	return (
		<Dialog open onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="text-base font-semibold">Edit {device.name}</DialogTitle>
					<DialogDescription>Changes reach the device the next time it syncs.</DialogDescription>
				</DialogHeader>
				<form
					id={`${id}-form`}
					className="space-y-4"
					onSubmit={(e) => {
						e.preventDefault();
						void save();
					}}
				>
					<FieldShell
						label="Name"
						htmlFor={`${id}-name`}
						error={trimmedName.length === 0 ? "Give the device a name." : undefined}
					>
						<Input
							id={`${id}-name`}
							value={name}
							maxLength={80}
							onChange={(e) => setName(e.target.value)}
							aria-invalid={trimmedName.length === 0 || undefined}
							autoComplete="off"
						/>
					</FieldShell>
					<GroupChecklist groups={groups} value={groupIds} onChange={setGroupIds} />
					<FieldShell
						label="Offline allowance"
						htmlFor={`${id}-hours`}
						error={hoursInvalid ? `Enter a whole number of hours from 1 to ${MAX_HOURS}.` : undefined}
						hint={`How long the device keeps taking check-ins without reaching your workspace. Leave blank to use the organisation default (${defaultOfflineHours} hours).`}
					>
						<div className="flex items-center gap-2">
							<Input
								id={`${id}-hours`}
								type="number"
								inputMode="numeric"
								min={1}
								max={MAX_HOURS}
								step={1}
								value={hours}
								placeholder={String(defaultOfflineHours)}
								onChange={(e) => setHours(e.target.value)}
								aria-invalid={hoursInvalid || undefined}
								className="tabular w-28"
							/>
							<span className="text-muted-foreground text-sm">hours</span>
						</div>
					</FieldShell>
				</form>
				{error ? <FormAlert>{error}</FormAlert> : null}
				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)}>
						Cancel
					</Button>
					<Button type="submit" form={`${id}-form`} disabled={!dirty || invalid || pending}>
						{pending ? <Spinner /> : null}
						Save changes
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
