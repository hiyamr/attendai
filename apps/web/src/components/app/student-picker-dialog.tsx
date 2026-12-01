"use client";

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
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useEffect, useId, useState, useTransition } from "react";

import { FormAlert } from "@/components/auth/form-bits";
import { api, errorMessage } from "@/lib/api";

type StudentHit = { id: string; name: string; code: string };

/** Search active students and tick some to add. `onAdd` does the saving and throws to show an error. */
export function StudentPickerDialog({
	open,
	onOpenChange,
	title,
	description,
	excludeIds,
	emptyMessage,
	noMatchMessage,
	onAdd,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: React.ReactNode;
	description: React.ReactNode;
	excludeIds: string[];
	/** Shown when nobody is left to add, without and with a search. */
	emptyMessage: string;
	noMatchMessage: string;
	onAdd: (ids: string[]) => Promise<void>;
}) {
	const [term, setTerm] = useState("");
	const [debounced, setDebounced] = useState("");
	const [selected, setSelected] = useState<Map<string, StudentHit>>(new Map());
	const [pending, startTransition] = useTransition();
	const [failure, setFailure] = useState<string | null>(null);
	const searchId = useId();
	const listId = useId();

	useEffect(() => {
		const timer = setTimeout(() => setDebounced(term.trim()), 250);
		return () => clearTimeout(timer);
	}, [term]);

	const query = useQuery({
		queryKey: ["students-search", debounced],
		enabled: open,
		queryFn: () =>
			api<{ items: StudentHit[]; total: number }>(
				`/students?status=active&pageSize=50${debounced ? `&q=${encodeURIComponent(debounced)}` : ""}`,
			),
	});
	const existing = new Set(excludeIds);
	const hits = (query.data?.items ?? []).filter((s) => !existing.has(s.id));

	function close(next: boolean) {
		if (!next) {
			setTerm("");
			setSelected(new Map());
			setFailure(null);
		}
		onOpenChange(next);
	}

	return (
		<Dialog open={open} onOpenChange={close}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>{description}</DialogDescription>
				</DialogHeader>
				<div className="relative">
					<Label htmlFor={searchId} className="sr-only">
						Search students
					</Label>
					<Search
						className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
						aria-hidden
					/>
					<Input
						id={searchId}
						type="search"
						value={term}
						onChange={(e) => setTerm(e.target.value)}
						placeholder="Search by name or code"
						className="pl-8"
						autoComplete="off"
					/>
				</div>
				<div
					className="max-h-72 overflow-y-auto rounded-md border"
					aria-live="polite"
					aria-busy={query.isFetching}
				>
					{query.isPending ? (
						<p className="text-muted-foreground flex items-center gap-2 px-3 py-6 text-sm">
							<Spinner />
							Looking up students
						</p>
					) : query.isError ? (
						<p className="text-destructive px-3 py-6 text-sm">{errorMessage(query.error)}</p>
					) : hits.length === 0 ? (
						<p className="text-muted-foreground px-3 py-6 text-sm">
							{debounced ? noMatchMessage : emptyMessage}
						</p>
					) : (
						<fieldset className="divide-y">
							<legend className="sr-only">Students to add</legend>
							{hits.map((s) => (
								<label
									key={s.id}
									htmlFor={`${listId}-${s.id}`}
									className="hover:bg-muted/60 flex min-h-10 cursor-pointer items-center gap-3 px-3 py-2 text-sm"
								>
									<Checkbox
										id={`${listId}-${s.id}`}
										checked={selected.has(s.id)}
										onCheckedChange={(next) => {
											const copy = new Map(selected);
											if (next) copy.set(s.id, s);
											else copy.delete(s.id);
											setSelected(copy);
										}}
									/>
									<span className="min-w-0 flex-1 truncate">{s.name}</span>
									<span className="text-muted-foreground tabular text-xs">{s.code}</span>
								</label>
							))}
						</fieldset>
					)}
				</div>
				{query.data && query.data.total > query.data.items.length ? (
					<p className="text-muted-foreground text-xs">
						Showing the first 50 matches. Search to narrow it down.
					</p>
				) : null}
				{failure ? <FormAlert>{failure}</FormAlert> : null}
				<DialogFooter>
					<Button variant="ghost" onClick={() => close(false)} disabled={pending}>
						Cancel
					</Button>
					<Button
						disabled={selected.size === 0 || pending}
						onClick={() =>
							startTransition(async () => {
								setFailure(null);
								try {
									await onAdd([...selected.keys()]);
									close(false);
								} catch (caught) {
									setFailure(errorMessage(caught));
								}
							})
						}
					>
						{pending ? <Spinner /> : null}
						{selected.size ? `Add ${selected.size} student${selected.size === 1 ? "" : "s"}` : "Add students"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
