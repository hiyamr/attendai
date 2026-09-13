"use client";

import { Button } from "@attendai/ui/components/button";
import { Label } from "@attendai/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { Spinner } from "@attendai/ui/components/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@attendai/ui/components/table";
import { Textarea } from "@attendai/ui/components/textarea";
import { cn } from "@attendai/ui/lib/utils";
import { CircleAlert, Download, FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import { Section } from "@/components/app/page-header";
import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

type PreviewRow = {
	line: number;
	data: { given_name: string; family_name: string; code: string; email: string; notes: string } | null;
	errors: string[];
};
type Preview = { total: number; valid: number; rows: PreviewRow[]; imported: number };

const TEMPLATE = ["given_name", "family_name", "code", "email", "notes"].join(",").concat("\r\n");

function downloadTemplate() {
	const url = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv;charset=utf-8" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = "students-template.csv";
	link.click();
	URL.revokeObjectURL(url);
}

export function ImportForm({ groups }: { groups: { id: string; name: string }[] }) {
	const router = useRouter();
	const ids = { csv: useId(), group: useId(), file: useId() };
	const fileInput = useRef<HTMLInputElement>(null);
	const [csv, setCsv] = useState("");
	const [fileName, setFileName] = useState<string | null>(null);
	const [groupId, setGroupId] = useState("");
	const [preview, setPreview] = useState<Preview | null>(null);
	const [checkedCsv, setCheckedCsv] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState<"check" | "import" | null>(null);

	const stale = preview !== null && checkedCsv !== `${groupId}\n${csv}`;
	const ready = preview !== null && !stale && preview.total > 0 && preview.valid === preview.total;
	const problems = preview ? preview.total - preview.valid : 0;

	async function run(commit: boolean) {
		setError(null);
		if (!csv.trim()) {
			setError("Choose a CSV file or paste some rows first.");
			return;
		}
		setPending(commit ? "import" : "check");
		try {
			const result = await api<Preview>("/students/import", {
				method: "POST",
				json: { csv, groupId: groupId || undefined, commit },
			});
			if (commit) {
				toast.success(`Imported ${result.imported} student${result.imported === 1 ? "" : "s"}.`);
				router.push(groupId ? (`/app/students?groupId=${groupId}` as never) : "/app/students");
				router.refresh();
				return;
			}
			setPreview(result);
			setCheckedCsv(`${groupId}\n${csv}`);
		} catch (caught) {
			setError(errorMessage(caught));
		} finally {
			setPending(null);
		}
	}

	return (
		<div className="space-y-6">
			<Section
				title="Add your file"
				description="The first row must be headings. Only given_name is required."
				actions={
					<Button variant="outline" size="sm" onClick={downloadTemplate}>
						<Download />
						Download template
					</Button>
				}
			>
				<div className="space-y-4 p-4">
					<div className="flex flex-wrap items-center gap-3">
						<input
							ref={fileInput}
							id={ids.file}
							type="file"
							accept=".csv,text/csv"
							className="sr-only"
							onChange={async (event) => {
								const file = event.target.files?.[0];
								if (!file) return;
								if (file.size > 2_000_000) {
									setError("That file is larger than 2 MB. Split it into smaller files.");
									return;
								}
								setCsv(await file.text());
								setFileName(file.name);
								setError(null);
								event.target.value = "";
							}}
						/>
						<Button variant="outline" onClick={() => fileInput.current?.click()}>
							<FileUp />
							Choose CSV file
						</Button>
						<span className="text-muted-foreground text-sm">
							{fileName ? `Loaded ${fileName}. You can edit the rows below.` : "or paste rows below"}
						</span>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={ids.csv}>CSV rows</Label>
						<Textarea
							id={ids.csv}
							rows={8}
							value={csv}
							spellCheck={false}
							onChange={(e) => setCsv(e.target.value)}
							placeholder={"given_name,family_name,code,email,notes\nAmira,Haddad,,,"}
							className="font-mono text-xs"
						/>
						<p className="text-muted-foreground text-xs">
							Columns: given_name, family_name, code, email, notes. Leave code blank to have one created. Up
							to 2,000 rows at a time.
						</p>
					</div>
					<div className="space-y-1.5 sm:max-w-xs">
						<Label htmlFor={ids.group}>Add everyone to a group (optional)</Label>
						<NativeSelect
							id={ids.group}
							value={groupId}
							onChange={(e) => setGroupId(e.target.value)}
							className="w-full"
						>
							<NativeSelectOption value="">No group</NativeSelectOption>
							{groups.map((g) => (
								<NativeSelectOption key={g.id} value={g.id}>
									{g.name}
								</NativeSelectOption>
							))}
						</NativeSelect>
					</div>
					{error ? <FormAlert>{error}</FormAlert> : null}
					<Button onClick={() => run(false)} disabled={pending !== null}>
						{pending === "check" ? <Spinner /> : null}
						Check file
					</Button>
				</div>
			</Section>

			{preview ? (
				<Section
					title="Check and import"
					description={
						stale
							? "The file or group has changed since the check. Check it again before importing."
							: preview.total === 0
								? "The file has headings but no rows."
								: problems === 0
									? `All ${preview.total} rows are ready.`
									: `${problems} of ${preview.total} rows need fixing. Edit them above, then check again.`
					}
					actions={
						<Button onClick={() => run(true)} disabled={!ready || pending !== null}>
							{pending === "import" ? <Spinner /> : null}
							Import {preview.valid} student{preview.valid === 1 ? "" : "s"}
						</Button>
					}
				>
					{preview.rows.length ? (
						<>
							<Table>
								<caption className="sr-only">Preview of imported rows</caption>
								<TableHeader>
									<TableRow className="hover:bg-transparent">
										<TableHead className="text-muted-foreground w-16 pl-4">Row</TableHead>
										<TableHead className="text-muted-foreground">Name</TableHead>
										<TableHead className="text-muted-foreground hidden sm:table-cell">Code</TableHead>
										<TableHead className="text-muted-foreground hidden md:table-cell">Email</TableHead>
										<TableHead className="text-muted-foreground pr-4">Check</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{preview.rows.map((row) => (
										<TableRow key={row.line} className={cn(row.errors.length > 0 && "bg-absent-soft/60")}>
											<TableCell className="text-muted-foreground tabular pl-4">{row.line}</TableCell>
											<TableCell className="max-w-0 truncate sm:max-w-none">
												{row.data
													? `${row.data.given_name} ${row.data.family_name}`.trim()
													: "Could not read"}
											</TableCell>
											<TableCell className="text-muted-foreground tabular hidden sm:table-cell">
												{row.data?.code || "Created on import"}
											</TableCell>
											<TableCell className="text-muted-foreground hidden md:table-cell">
												{row.data?.email || ""}
											</TableCell>
											<TableCell className="pr-4 whitespace-normal">
												{row.errors.length ? (
													<span className="text-destructive flex items-start gap-1.5 text-sm">
														<CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
														{row.errors.join(". ")}
													</span>
												) : (
													<span className="text-present text-sm">Ready</span>
												)}
											</TableCell>
										</TableRow>
									))}
								</TableBody>
							</Table>
							{preview.total > preview.rows.length ? (
								<p className="text-muted-foreground border-t px-4 py-3 text-sm">
									Showing the first {preview.rows.length} of {preview.total} rows.
								</p>
							) : null}
						</>
					) : null}
				</Section>
			) : null}
		</div>
	);
}
