"use client";

import { ROLE_LABELS, type Role } from "@attendai/shared/permissions";
import { Button } from "@attendai/ui/components/button";
import { Checkbox } from "@attendai/ui/components/checkbox";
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
import { Textarea } from "@attendai/ui/components/textarea";
import { zodResolver } from "@hookform/resolvers/zod";
import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { ColourPicker, FieldShell } from "@/components/app/form-controls";
import { GROUP_COLOURS, type GroupColour } from "@/components/app/group";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { ApiError, api, errorMessage } from "@/lib/api";

export type MemberOption = { memberId: string; name: string; email: string; role: string };
export type OrgDefaults = { late: number; opens: number; closes: number };
export type GroupInitial = {
	id: string;
	name: string;
	description: string | null;
	colour: string;
	tutorMemberIds: string[];
	lateThresholdMinutes: number | null;
	windowOpensMinutesBefore: number | null;
	windowClosesMinutesAfter: number | null;
};

const optionalMinutes = (min: number, max: number) =>
	z
		.string()
		.trim()
		.refine((v) => v === "" || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), {
			message: `Enter a whole number from ${min} to ${max}, or leave it blank.`,
		});

const schema = z.object({
	name: z.string().trim().min(1, "Give the group a name.").max(80, "Use 80 characters or fewer."),
	description: z.string().trim().max(500, "Keep it under 500 characters."),
	colour: z.enum(GROUP_COLOURS),
	tutorMemberIds: z.array(z.string()),
	late: optionalMinutes(0, 120),
	opens: optionalMinutes(0, 240),
	closes: optionalMinutes(5, 480),
});
type Values = z.infer<typeof schema>;

const toNumber = (v: string) => (v === "" ? null : Number(v));
const toText = (v: number | null) => (v === null ? "" : String(v));

export function GroupFormDialog({
	members,
	defaults,
	group,
}: {
	members: MemberOption[];
	defaults: OrgDefaults;
	group?: GroupInitial;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const ids = { description: useId(), late: useId(), opens: useId(), closes: useId(), tutor: useId() };
	const initial: Values = {
		name: group?.name ?? "",
		description: group?.description ?? "",
		colour: (GROUP_COLOURS as readonly string[]).includes(group?.colour ?? "")
			? (group?.colour as GroupColour)
			: "moss",
		tutorMemberIds: group?.tutorMemberIds ?? [],
		late: toText(group?.lateThresholdMinutes ?? null),
		opens: toText(group?.windowOpensMinutesBefore ?? null),
		closes: toText(group?.windowClosesMinutesAfter ?? null),
	};
	const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: initial });
	const errors = form.formState.errors;

	return (
		<>
			{group ? (
				<Button variant="outline" onClick={() => setOpen(true)}>
					<Pencil />
					Edit
				</Button>
			) : (
				<Button onClick={() => setOpen(true)}>
					<Plus />
					Create group
				</Button>
			)}
			<Dialog
				open={open}
				onOpenChange={(next) => {
					if (!next) {
						form.reset(initial);
						setError(null);
					}
					setOpen(next);
				}}
			>
				<DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
					<form
						noValidate
						className="grid gap-5"
						onSubmit={form.handleSubmit(async (values) => {
							setError(null);
							const payload = {
								name: values.name,
								description: values.description,
								colour: values.colour,
								tutorMemberIds: values.tutorMemberIds,
								lateThresholdMinutes: toNumber(values.late),
								windowOpensMinutesBefore: toNumber(values.opens),
								windowClosesMinutesAfter: toNumber(values.closes),
							};
							try {
								if (group) {
									await api(`/groups/${group.id}`, { method: "PATCH", json: payload });
									toast.success("Group updated.");
									setOpen(false);
									router.refresh();
								} else {
									const created = await api<{ id: string }>("/groups", { method: "POST", json: payload });
									toast.success(`${values.name} created. Add students and a weekly schedule next.`);
									setOpen(false);
									form.reset();
									router.push(`/app/groups/${created.id}` as never);
								}
							} catch (caught) {
								if (caught instanceof ApiError && caught.fieldErrors().name) {
									form.setError("name", { message: caught.fieldErrors().name });
								}
								setError(errorMessage(caught));
							}
						})}
					>
						<DialogHeader>
							<DialogTitle>{group ? `Edit ${group.name}` : "Create a group"}</DialogTitle>
							<DialogDescription>
								A group is a class or cohort that meets regularly. Its colour marks its sessions on the
								planner.
							</DialogDescription>
						</DialogHeader>
						{error ? <FormAlert>{error}</FormAlert> : null}

						<TextField
							label="Name"
							autoComplete="off"
							error={errors.name?.message}
							{...form.register("name")}
						/>
						<FieldShell
							label="Description (optional)"
							htmlFor={ids.description}
							error={errors.description?.message}
						>
							<Textarea id={ids.description} rows={2} {...form.register("description")} />
						</FieldShell>
						<FieldShell label="Colour">
							<Controller
								control={form.control}
								name="colour"
								render={({ field }) => <ColourPicker value={field.value} onChange={field.onChange} />}
							/>
						</FieldShell>

						<FieldShell
							label="Tutors"
							hint="Tutors see and run this group's sessions. Administrators can see every group anyway."
						>
							<Controller
								control={form.control}
								name="tutorMemberIds"
								render={({ field }) =>
									members.length ? (
										<fieldset className="max-h-48 divide-y overflow-y-auto rounded-md border">
											<legend className="sr-only">Tutors</legend>
											{members.map((m) => {
												const checked = field.value.includes(m.memberId);
												return (
													<label
														key={m.memberId}
														htmlFor={`${ids.tutor}-${m.memberId}`}
														className="hover:bg-muted/60 flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm"
													>
														<Checkbox
															id={`${ids.tutor}-${m.memberId}`}
															checked={checked}
															onCheckedChange={(next) =>
																field.onChange(
																	next
																		? [...field.value, m.memberId]
																		: field.value.filter((id) => id !== m.memberId),
																)
															}
														/>
														<span className="min-w-0 flex-1 truncate">{m.name}</span>
														<span className="text-muted-foreground shrink-0 text-xs">
															{ROLE_LABELS[m.role as Role] ?? m.role}
														</span>
													</label>
												);
											})}
										</fieldset>
									) : (
										<p className="text-muted-foreground text-sm">
											Invite members from Settings to assign tutors.
										</p>
									)
								}
							/>
						</FieldShell>

						<fieldset className="space-y-3 rounded-md border px-3 pt-2 pb-3">
							<legend className="px-1 text-sm font-medium">Attendance rules</legend>
							<p className="text-muted-foreground text-xs">
								Leave a field blank to use the organisation default shown in it.
							</p>
							<div className="grid gap-3 sm:grid-cols-3">
								<MinutesField
									id={ids.late}
									label="Late after"
									placeholder={defaults.late}
									error={errors.late?.message}
									{...form.register("late")}
								/>
								<MinutesField
									id={ids.opens}
									label="Check-in opens"
									suffix="min before"
									placeholder={defaults.opens}
									error={errors.opens?.message}
									{...form.register("opens")}
								/>
								<MinutesField
									id={ids.closes}
									label="Check-in closes"
									suffix="min after"
									placeholder={defaults.closes}
									error={errors.closes?.message}
									{...form.register("closes")}
								/>
							</div>
						</fieldset>

						<DialogFooter>
							<Button type="button" variant="ghost" onClick={() => setOpen(false)}>
								Cancel
							</Button>
							<Button type="submit" disabled={form.formState.isSubmitting}>
								{form.formState.isSubmitting ? <Spinner /> : null}
								{group ? "Save changes" : "Create group"}
							</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog>
		</>
	);
}

function MinutesField({
	id,
	label,
	suffix = "min",
	placeholder,
	error,
	...props
}: Omit<React.ComponentProps<"input">, "placeholder"> & {
	id: string;
	label: string;
	suffix?: string;
	placeholder: number;
	error?: string;
}) {
	return (
		<FieldShell label={label} htmlFor={id} error={error}>
			<div className="flex items-center gap-2">
				<Input
					id={id}
					inputMode="numeric"
					placeholder={String(placeholder)}
					aria-invalid={error ? true : undefined}
					className="tabular w-20"
					{...props}
				/>
				<span className="text-muted-foreground text-xs">{suffix}</span>
			</div>
		</FieldShell>
	);
}
