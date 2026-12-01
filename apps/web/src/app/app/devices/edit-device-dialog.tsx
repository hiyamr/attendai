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
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { FieldShell } from "@/components/app/form-controls";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

import { type DeviceRow, GroupChecklist, type GroupOption } from "./shared";

const MAX_HOURS = 14 * 24;

function sameSet(a: string[], b: string[]) {
	return a.length === b.length && a.every((value) => b.includes(value));
}

const schema = z.object({
	name: z.string().trim().min(1, "Give the device a name.").max(80),
	groupIds: z.array(z.string()),
	hours: z
		.string()
		.trim()
		.refine((v) => v === "" || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= MAX_HOURS), {
			message: `Enter a whole number of hours from 1 to ${MAX_HOURS}.`,
		}),
});
type Values = z.infer<typeof schema>;

type Props = {
	device: DeviceRow | null;
	groups: GroupOption[];
	defaultOfflineHours: number;
	onOpenChange: (open: boolean) => void;
};

export function EditDeviceDialog({ device, ...props }: Props) {
	if (!device) return <Dialog open={false} />;
	return <EditDeviceForm key={device.id} device={device} {...props} />;
}

function EditDeviceForm({
	device,
	groups,
	defaultOfflineHours,
	onOpenChange,
}: Props & { device: DeviceRow }) {
	const router = useRouter();
	const id = useId();
	const [error, setError] = useState<string | null>(null);
	const form = useForm<Values>({
		resolver: zodResolver(schema),
		mode: "onChange",
		defaultValues: {
			name: device.name,
			groupIds: device.groups.map((g) => g.id),
			hours: device.offlineGrantHours === null ? "" : String(device.offlineGrantHours),
		},
	});
	const [name, groupIds, hours] = useWatch({ control: form.control, name: ["name", "groupIds", "hours"] });
	const { errors, isSubmitting, isValid } = form.formState;

	const trimmedName = name.trim();
	const parsedHours = hours.trim() === "" ? null : Number(hours);
	const nameChanged = trimmedName !== device.name;
	const groupsChanged = !sameSet(
		groupIds,
		device.groups.map((g) => g.id),
	);
	const hoursChanged = parsedHours !== device.offlineGrantHours;
	const dirty = nameChanged || groupsChanged || hoursChanged;

	const save = form.handleSubmit(async () => {
		if (!dirty) return;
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
		}
	});

	return (
		<Dialog open onOpenChange={onOpenChange}>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="text-base font-semibold">Edit {device.name}</DialogTitle>
					<DialogDescription>Changes reach the device the next time it syncs.</DialogDescription>
				</DialogHeader>
				<form id={`${id}-form`} className="space-y-4" onSubmit={save}>
					<FieldShell label="Name" htmlFor={`${id}-name`} error={errors.name?.message}>
						<Input
							id={`${id}-name`}
							maxLength={80}
							aria-invalid={errors.name ? true : undefined}
							autoComplete="off"
							{...form.register("name")}
						/>
					</FieldShell>
					<Controller
						control={form.control}
						name="groupIds"
						render={({ field }) => (
							<GroupChecklist groups={groups} value={field.value} onChange={field.onChange} />
						)}
					/>
					<FieldShell
						label="Offline allowance"
						htmlFor={`${id}-hours`}
						error={errors.hours?.message}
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
								placeholder={String(defaultOfflineHours)}
								aria-invalid={errors.hours ? true : undefined}
								className="tabular w-28"
								{...form.register("hours")}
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
					<Button type="submit" form={`${id}-form`} disabled={!dirty || !isValid || isSubmitting}>
						{isSubmitting ? <Spinner /> : null}
						Save changes
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
