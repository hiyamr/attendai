"use client";

import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { Textarea } from "@attendai/ui/components/textarea";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { ButtonLink } from "@/components/app/button-link";

import { FieldShell, ToggleRow } from "@/components/app/form-controls";
import { useOrg } from "@/components/app/org-context";
import { FormAlert, TextField } from "@/components/auth/form-bits";
import { ApiError, api, errorMessage } from "@/lib/api";

import { GroupChecklist, type GroupOption } from "./group-checklist";

const baseSchema = z.object({
	givenName: z.string().trim().min(1, "Enter a given name.").max(80, "Use 80 characters or fewer."),
	familyName: z.string().trim().max(80, "Use 80 characters or fewer."),
	code: z
		.string()
		.trim()
		.max(24, "Use 24 characters or fewer.")
		.regex(/^[A-Za-z0-9-]*$/, "Use letters, numbers and hyphens only."),
	email: z.union([z.literal(""), z.email("Enter a valid email address, or leave it blank.")]),
	notes: z.string().max(2000, "Keep notes under 2,000 characters."),
	groupIds: z.array(z.string()),
	biometricConsent: z.boolean(),
});
type Values = z.infer<typeof baseSchema>;

export function StudentForm({
	groups,
	student,
	faceAvailable = false,
}: {
	groups: GroupOption[];
	/** Shows the face check-in consent switch when adding a student. */
	faceAvailable?: boolean;
	student?: {
		id: string;
		givenName: string;
		familyName: string;
		code: string;
		email: string | null;
		notes: string | null;
		groupIds: string[];
	};
}) {
	const router = useRouter();
	const { role } = useOrg();
	const isTutor = role === "tutor";
	const [error, setError] = useState<string | null>(null);
	const notesId = useId();
	const available = new Set(groups.map((g) => g.id));
	const schema = isTutor
		? baseSchema.refine((v) => v.groupIds.some((id) => available.has(id)), {
				path: ["groupIds"],
				message: "Choose at least one of your groups.",
			})
		: baseSchema;
	const form = useForm<Values>({
		resolver: zodResolver(schema),
		defaultValues: {
			givenName: student?.givenName ?? "",
			familyName: student?.familyName ?? "",
			code: student?.code ?? "",
			email: student?.email ?? "",
			notes: student?.notes ?? "",
			groupIds: (student?.groupIds ?? []).filter((id) => available.has(id)),
			biometricConsent: true,
		},
	});
	const errors = form.formState.errors;
	const cancelHref = student ? `/app/students/${student.id}` : "/app/students";

	return (
		<form
			noValidate
			className="max-w-2xl space-y-6"
			onSubmit={form.handleSubmit(async (values) => {
				setError(null);
				const payload = {
					givenName: values.givenName,
					familyName: values.familyName,
					email: values.email,
					notes: values.notes,
					groupIds: values.groupIds,
					...(values.code ? { code: values.code } : {}),
				};
				try {
					if (student) {
						await api(`/students/${student.id}`, { method: "PATCH", json: payload });
						toast.success("Changes saved.");
						router.push(`/app/students/${student.id}` as never);
					} else {
						const created = await api<{ id: string; code: string }>("/students", {
							method: "POST",
							json: { ...payload, biometricConsent: faceAvailable && values.biometricConsent },
						});
						toast.success(`Student added with code ${created.code}.`);
						router.push(`/app/students/${created.id}` as never);
					}
					router.refresh();
				} catch (caught) {
					if (caught instanceof ApiError) {
						const fields = caught.fieldErrors();
						for (const [path, message] of Object.entries(fields)) {
							if (path in values) form.setError(path as keyof Values, { message });
						}
						if (caught.code === "conflict" && caught.message.includes("code")) {
							form.setError("code", { message: caught.message });
							return;
						}
					}
					setError(errorMessage(caught));
				}
			})}
		>
			{error ? <FormAlert>{error}</FormAlert> : null}

			<div className="grid gap-4 sm:grid-cols-2">
				<TextField
					label="Given name"
					autoComplete="off"
					error={errors.givenName?.message}
					{...form.register("givenName")}
				/>
				<TextField
					label="Family name"
					autoComplete="off"
					error={errors.familyName?.message}
					hint="Optional"
					{...form.register("familyName")}
				/>
				<TextField
					label="Student code"
					autoComplete="off"
					error={errors.code?.message}
					hint={
						student
							? "Shown on the kiosk and in exports. Changing it does not affect history."
							: "Optional. Leave blank and we will create a six-digit code."
					}
					{...form.register("code")}
				/>
				<TextField
					label="Email"
					type="email"
					autoComplete="off"
					error={errors.email?.message}
					hint="Optional. Only staff see it."
					{...form.register("email")}
				/>
			</div>

			<FieldShell
				label={isTutor ? "Groups" : "Groups (optional)"}
				error={errors.groupIds?.message}
				hint={
					isTutor
						? "Pick at least one of your groups. You can only see students in groups you teach."
						: "They will be expected at every upcoming session of these groups."
				}
			>
				<Controller
					control={form.control}
					name="groupIds"
					render={({ field }) => (
						<GroupChecklist
							groups={groups}
							value={field.value}
							onChange={field.onChange}
							invalid={Boolean(errors.groupIds)}
						/>
					)}
				/>
			</FieldShell>

			<FieldShell
				label="Notes"
				htmlFor={notesId}
				error={errors.notes?.message}
				hint="Optional. Visible to staff only, never on the kiosk."
			>
				<Textarea
					id={notesId}
					rows={4}
					aria-invalid={errors.notes ? true : undefined}
					{...form.register("notes")}
				/>
			</FieldShell>

			{!student && faceAvailable ? (
				<Controller
					control={form.control}
					name="biometricConsent"
					render={({ field }) => (
						<div className="rounded-lg border px-4">
							<ToggleRow
								title="Agreed to face check-in"
								description="Leave this on only for adults who have said yes. Turn it off if they haven't agreed or you haven't asked yet. You can change it later from their profile."
								checked={field.value}
								onCheckedChange={field.onChange}
							/>
						</div>
					)}
				/>
			) : null}

			<div className="flex flex-wrap gap-2 border-t pt-5">
				<Button type="submit" disabled={form.formState.isSubmitting}>
					{form.formState.isSubmitting ? <Spinner /> : null}
					{student ? "Save changes" : "Add student"}
				</Button>
				<ButtonLink variant="ghost" href={cancelHref as never}>
					Cancel
				</ButtonLink>
			</div>
		</form>
	);
}
