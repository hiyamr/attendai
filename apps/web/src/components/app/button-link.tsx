import { buttonVariants } from "@attendai/ui/components/button";
import { cn } from "@attendai/ui/lib/utils";
import type { VariantProps } from "class-variance-authority";
import Link from "next/link";
import type { ComponentProps } from "react";

/** A navigation link that looks like a button but keeps link semantics. */
export function ButtonLink({
	className,
	variant,
	size,
	...props
}: ComponentProps<typeof Link> & VariantProps<typeof buttonVariants>) {
	return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
