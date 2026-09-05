import { buttonVariants } from "@attendai/ui/components/button";
import { cn } from "@attendai/ui/lib/utils";
import Link from "next/link";
import type { ComponentProps } from "react";

/** One container width for the whole public site: gutters grow on wide screens, the measure does not. */
export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
	return <div className={cn("mx-auto w-full max-w-[76rem] px-4 sm:px-6 lg:px-8", className)}>{children}</div>;
}

/** A link styled as the site's buttons. Links stay links, so they are not announced as buttons. */
export function LinkButton({
	variant = "default",
	size = "lg",
	className,
	...props
}: ComponentProps<typeof Link> & {
	variant?: "default" | "outline" | "ghost";
	size?: "default" | "lg" | "xl";
}) {
	return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export function SectionHeading({
	id,
	title,
	children,
	className,
}: {
	id?: string;
	title: string;
	children?: React.ReactNode;
	className?: string;
}) {
	return (
		<div className={cn("max-w-[38rem]", className)}>
			<h2
				id={id}
				className="min-w-0 text-[1.875rem] leading-[1.1] font-semibold tracking-[-0.025em] [overflow-wrap:break-word] sm:text-[2.375rem]"
			>
				{title}
			</h2>
			{children ? (
				<div className="text-muted-foreground mt-4 space-y-4 text-[1.0625rem] leading-7">{children}</div>
			) : null}
		</div>
	);
}

/** The opening of an inner page: a heading and one short paragraph, left aligned. */
export function PageIntro({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<Container className="pt-14 pb-12 sm:pt-20 sm:pb-16">
			<h1 className="max-w-[44rem] min-w-0 text-[2.5rem] leading-[1.04] font-semibold tracking-[-0.03em] [overflow-wrap:break-word] sm:text-[3.25rem]">
				{title}
			</h1>
			<div className="text-muted-foreground mt-5 max-w-[40rem] space-y-4 text-lg leading-8">{children}</div>
		</Container>
	);
}

/** Inline text link in running copy. */
export function TextLink({ className, ...props }: ComponentProps<typeof Link>) {
	return (
		<Link
			className={cn(
				"text-primary decoration-primary/35 hover:decoration-primary focus-visible:ring-ring rounded-sm font-medium underline underline-offset-[0.2em] transition-[text-decoration-color] outline-none focus-visible:ring-2",
				className,
			)}
			{...props}
		/>
	);
}

/**
 * Closing call to action, drawn as an empty magnet slot on the planner: a dashed edge
 * means a session that has not started yet.
 */
export function ClosingSlot({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<Container className="py-20 sm:py-28">
			<section
				aria-labelledby="closing-heading"
				className="border-primary/40 bg-surface rounded-lg border-2 border-dashed px-6 py-10 sm:px-12 sm:py-14"
			>
				<h2
					id="closing-heading"
					className="max-w-[30rem] text-[1.875rem] leading-[1.1] font-semibold tracking-[-0.025em] sm:text-[2.375rem]"
				>
					{title}
				</h2>
				<p className="text-muted-foreground mt-4 max-w-[34rem] text-[1.0625rem] leading-7">{children}</p>
				<div className="mt-8 flex flex-col gap-3 sm:flex-row">
					<LinkButton href="/sign-up">Create an account</LinkButton>
					<LinkButton href="/sign-in" variant="outline">
						Sign in
					</LinkButton>
				</div>
			</section>
		</Container>
	);
}
