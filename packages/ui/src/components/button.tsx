import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const buttonVariants = cva(
	"group/button focus-visible:ring-ring focus-visible:ring-offset-background aria-invalid:border-destructive relative inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out outline-none select-none focus-visible:ring-2 focus-visible:ring-offset-2 active:not-aria-[haspopup]:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default: "bg-primary text-primary-foreground hover:bg-primary-hover",
				outline:
					"border-border-strong bg-surface text-foreground hover:bg-muted aria-expanded:bg-muted dark:bg-surface",
				secondary:
					"bg-secondary text-secondary-foreground hover:bg-secondary-hover aria-expanded:bg-secondary-hover",
				ghost: "text-foreground hover:bg-muted aria-expanded:bg-muted",
				destructive:
					"bg-destructive text-destructive-foreground hover:bg-destructive-hover focus-visible:ring-destructive",
				"destructive-outline":
					"border-destructive/40 bg-surface text-destructive hover:bg-destructive/8 focus-visible:ring-destructive",
				link: "text-primary decoration-primary/40 hover:decoration-primary h-auto px-0 underline underline-offset-4",
			},
			size: {
				default: "h-9 gap-2 px-3.5 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
				xs: "h-7 gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3.5",
				sm: "h-8 gap-1.5 px-3 [&_svg:not([class*='size-'])]:size-3.5",
				lg: "h-11 gap-2 px-5 text-[0.9375rem]",
				xl: "h-14 gap-2.5 px-6 text-base [&_svg:not([class*='size-'])]:size-5",
				icon: "size-9",
				"icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3.5",
				"icon-sm": "size-8",
				"icon-lg": "size-11",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
		},
	},
);

function Button({
	className,
	variant = "default",
	size = "default",
	nativeButton,
	...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
	return (
		<ButtonPrimitive
			data-slot="button"
			className={cn(buttonVariants({ variant, size, className }))}
			nativeButton={nativeButton ?? props.render === undefined}
			{...props}
		/>
	);
}

export { Button, buttonVariants };
