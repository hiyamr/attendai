import { buttonVariants } from "@attendai/ui/components/button";
import { cn } from "@attendai/ui/lib/utils";
import Link from "next/link";
import type { ComponentProps } from "react";

/** A navigation link that looks like a button but keeps link semantics. */
export function ButtonLink({
	className,
	variant,
	size,
	...props
}: ComponentProps<typeof Link> & NonNullable<Parameters<typeof buttonVariants>[0]>) {
	return <Link className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
