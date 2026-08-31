import { cn } from "@attendai/ui/lib/utils";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";

export function PageHeader({
	title,
	description,
	actions,
	back,
	className,
	children,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
	back?: { href: ComponentProps<typeof Link>["href"]; label: string };
	className?: string;
	children?: React.ReactNode;
}) {
	return (
		<header className={cn("flex flex-col gap-4 pb-6", className)}>
			{back ? (
				<Link
					href={back.href}
					className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-1 inline-flex w-fit items-center gap-1 rounded-sm text-sm outline-none focus-visible:ring-2"
				>
					<ChevronLeft className="size-4" aria-hidden />
					{back.label}
				</Link>
			) : null}
			<div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
				<div className="min-w-0 space-y-1">
					<h1 className="text-2xl font-semibold tracking-[-0.025em] sm:text-[1.75rem]">{title}</h1>
					{description ? <p className="text-muted-foreground max-w-2xl text-sm">{description}</p> : null}
				</div>
				{actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
			</div>
			{children}
		</header>
	);
}

export function Section({
	title,
	description,
	actions,
	children,
	className,
}: {
	title: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<section className={cn("bg-surface rounded-lg border", className)}>
			<div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
				<div className="min-w-0">
					<h2 className="text-[0.9375rem] font-semibold tracking-[-0.01em]">{title}</h2>
					{description ? <p className="text-muted-foreground text-xs">{description}</p> : null}
				</div>
				{actions}
			</div>
			<div>{children}</div>
		</section>
	);
}

export function EmptyNote({
	title,
	children,
	action,
	icon: Icon,
}: {
	title: string;
	children?: React.ReactNode;
	action?: React.ReactNode;
	icon?: React.ComponentType<{ className?: string }>;
}) {
	return (
		<div className="flex flex-col items-start gap-2 px-4 py-8 sm:items-center sm:text-center">
			{Icon ? (
				<span className="text-muted-foreground mb-1 grid size-9 place-items-center rounded-md border border-dashed">
					<Icon className="size-4.5" />
				</span>
			) : null}
			<p className="text-sm font-medium">{title}</p>
			{children ? <p className="text-muted-foreground max-w-sm text-sm">{children}</p> : null}
			{action ? <div className="mt-2">{action}</div> : null}
		</div>
	);
}
