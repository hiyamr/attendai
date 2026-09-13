"use client";

import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@attendai/ui/components/native-select";
import { TableHead } from "@attendai/ui/components/table";
import { cn } from "@attendai/ui/lib/utils";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { ButtonLink } from "@/components/app/button-link";

/** Updates the current URL's search params, resetting pagination unless told otherwise. */
export function useSetParams() {
	const router = useRouter();
	const pathname = usePathname();
	const params = useSearchParams();
	const [pending, startTransition] = useTransition();

	function hrefWith(updates: Record<string, string | null>, resetPage = true) {
		const next = new URLSearchParams(params.toString());
		for (const [key, value] of Object.entries(updates)) {
			if (value === null || value === "") next.delete(key);
			else next.set(key, value);
		}
		if (resetPage && !("page" in updates)) next.delete("page");
		const qs = next.toString();
		return `${pathname}${qs ? `?${qs}` : ""}`;
	}

	function set(updates: Record<string, string | null>, resetPage = true) {
		startTransition(() => router.replace(hrefWith(updates, resetPage) as never, { scroll: false }));
	}

	return { set, hrefWith, pending, params };
}

export function SearchFilter({
	param = "q",
	label,
	placeholder,
	className,
}: {
	param?: string;
	label: string;
	placeholder?: string;
	className?: string;
}) {
	const { set, params } = useSetParams();
	const id = useId();
	const current = params.get(param) ?? "";
	const [value, setValue] = useState(current);
	const lastSent = useRef(current);

	useEffect(() => {
		if (current !== lastSent.current) {
			lastSent.current = current;
			setValue(current);
		}
	}, [current]);

	useEffect(() => {
		if (value.trim() === lastSent.current) return;
		const timer = setTimeout(() => {
			lastSent.current = value.trim();
			set({ [param]: value.trim() || null });
		}, 300);
		return () => clearTimeout(timer);
	}, [value, param, set]);

	return (
		<div className={cn("relative min-w-0", className)}>
			<label htmlFor={id} className="sr-only">
				{label}
			</label>
			<Search
				className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
				aria-hidden
			/>
			<Input
				id={id}
				type="search"
				value={value}
				onChange={(e) => setValue(e.target.value)}
				placeholder={placeholder}
				className="pl-8"
				autoComplete="off"
			/>
		</div>
	);
}

export function SelectFilter({
	param,
	label,
	options,
	allLabel,
	defaultValue = "",
	className,
}: {
	param: string;
	label: string;
	options: { value: string; label: string }[];
	allLabel?: string;
	defaultValue?: string;
	className?: string;
}) {
	const { set, params } = useSetParams();
	const id = useId();
	const value = params.get(param) ?? defaultValue;
	return (
		<div className={cn("min-w-0", className)}>
			<label htmlFor={id} className="sr-only">
				{label}
			</label>
			<NativeSelect
				id={id}
				value={value}
				onChange={(e) => set({ [param]: e.target.value === defaultValue ? null : e.target.value })}
				className="w-full"
			>
				{allLabel !== undefined ? <NativeSelectOption value="">{allLabel}</NativeSelectOption> : null}
				{options.map((option) => (
					<NativeSelectOption key={option.value} value={option.value}>
						{option.label}
					</NativeSelectOption>
				))}
			</NativeSelect>
		</div>
	);
}

export function DateFilter({
	param,
	label,
	className,
}: {
	param: string;
	label: string;
	className?: string;
}) {
	const { set, params } = useSetParams();
	const id = useId();
	return (
		<div className={cn("flex min-w-0 items-center gap-2", className)}>
			<label htmlFor={id} className="text-muted-foreground shrink-0 text-sm">
				{label}
			</label>
			<Input
				id={id}
				type="date"
				value={params.get(param) ?? ""}
				onChange={(e) => set({ [param]: e.target.value || null })}
				className="tabular w-full min-w-0"
			/>
		</div>
	);
}

export function ClearFilters({ keys, className }: { keys: string[]; className?: string }) {
	const { hrefWith } = useSetParams();
	return (
		<Link
			href={hrefWith(Object.fromEntries(keys.map((key) => [key, null]))) as never}
			className={cn("text-primary text-sm underline-offset-4 hover:underline", className)}
		>
			Clear filters
		</Link>
	);
}

export function SortHeader({
	column,
	label,
	sort,
	dir,
	className,
	align = "left",
}: {
	column: string;
	label: string;
	sort: string;
	dir: "asc" | "desc";
	className?: string;
	align?: "left" | "right";
}) {
	const { hrefWith } = useSetParams();
	const active = sort === column;
	const nextDir = active && dir === "asc" ? "desc" : "asc";
	const Icon = active ? (dir === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
	return (
		<TableHead
			aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
			className={cn(align === "right" && "text-right", className)}
		>
			<Link
				href={hrefWith({ sort: column, dir: nextDir }) as never}
				scroll={false}
				className={cn(
					"hover:text-foreground focus-visible:ring-ring -mx-1 inline-flex items-center gap-1 rounded-sm px-1 py-0.5 outline-none focus-visible:ring-2",
					active ? "text-foreground" : "text-muted-foreground",
				)}
			>
				{label}
				<Icon className={cn("size-3.5", !active && "opacity-60")} aria-hidden />
				<span className="sr-only">
					{active ? `, sorted ${dir === "asc" ? "ascending" : "descending"}. ` : ". "}
					Sort {nextDir === "asc" ? "ascending" : "descending"}
				</span>
			</Link>
		</TableHead>
	);
}

export function Pagination({
	total,
	page,
	pageSize,
	noun,
	pluralNoun = `${noun}s`,
}: {
	total: number;
	page: number;
	pageSize: number;
	noun: string;
	pluralNoun?: string;
}) {
	const { hrefWith } = useSetParams();
	const pages = Math.max(1, Math.ceil(total / pageSize));
	const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
	const last = Math.min(total, page * pageSize);
	const label = total === 1 ? noun : pluralNoun;
	return (
		<nav
			aria-label="Pagination"
			className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm"
		>
			<p className="text-muted-foreground tabular">
				{total === 0
					? `No ${pluralNoun}`
					: first > total
						? `Page ${page} is past the end of ${total.toLocaleString("en-GB")} ${label}`
						: `Showing ${first.toLocaleString("en-GB")} to ${last.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")} ${label}`}
			</p>
			{pages > 1 || page > 1 ? (
				<div className="flex items-center gap-2">
					<span className="text-muted-foreground tabular hidden sm:inline">
						Page {page} of {pages}
					</span>
					{page > 1 ? (
						<ButtonLink
							variant="outline"
							size="sm"
							href={hrefWith({ page: String(Math.min(page - 1, pages)) }, false) as never}
						>
							<ChevronLeft />
							Previous
						</ButtonLink>
					) : (
						<Button variant="outline" size="sm" disabled>
							<ChevronLeft />
							Previous
						</Button>
					)}
					{page < pages ? (
						<ButtonLink
							variant="outline"
							size="sm"
							href={hrefWith({ page: String(page + 1) }, false) as never}
						>
							Next
							<ChevronRight />
						</ButtonLink>
					) : (
						<Button variant="outline" size="sm" disabled>
							Next
							<ChevronRight />
						</Button>
					)}
				</div>
			) : null}
		</nav>
	);
}
