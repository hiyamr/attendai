import { Button } from "@attendai/ui/components/button";
import { Spinner } from "@attendai/ui/components/spinner";
import { cn } from "@attendai/ui/lib/utils";
import { Info, Lock } from "lucide-react";

/** Heading for a settings page, sitting under the shared "Settings" page title. */
export function SettingsHeading({ title, description }: { title: string; description?: React.ReactNode }) {
	return (
		<div className="mb-5 space-y-1">
			<h2 className="text-xl font-semibold tracking-[-0.02em]">{title}</h2>
			{description ? <p className="text-muted-foreground max-w-2xl text-sm">{description}</p> : null}
		</div>
	);
}

/** A bordered settings panel. Sections stack with space between them. */
export function Panel({
	title,
	description,
	children,
	footer,
	className,
	id,
	tone,
}: {
	title?: React.ReactNode;
	description?: React.ReactNode;
	children: React.ReactNode;
	footer?: React.ReactNode;
	className?: string;
	id?: string;
	tone?: "danger";
}) {
	return (
		<section
			id={id}
			className={cn(
				"bg-surface scroll-mt-20 rounded-lg border",
				tone === "danger" && "border-destructive/35",
				className,
			)}
		>
			{title ? (
				<div className="space-y-0.5 px-4 pt-4">
					<h3 className="text-[0.9375rem] font-semibold tracking-[-0.01em]">{title}</h3>
					{description ? <p className="text-muted-foreground text-sm">{description}</p> : null}
				</div>
			) : null}
			<div className="@container px-4 py-4">{children}</div>
			{footer ? (
				<div className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">{footer}</div>
			) : null}
		</section>
	);
}

export function ReadOnlyNote({ children }: { children: React.ReactNode }) {
	return (
		<p className="text-muted-foreground mb-5 flex items-start gap-2 rounded-md border border-dashed px-3 py-2.5 text-sm">
			<Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
			<span>{children}</span>
		</p>
	);
}

export function InfoNote({ children, className }: { children: React.ReactNode; className?: string }) {
	return (
		<p className={cn("bg-muted/60 flex items-start gap-2 rounded-md px-3 py-2.5 text-sm", className)}>
			<Info className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
			<span>{children}</span>
		</p>
	);
}

/** Footer buttons for a form with dirty tracking. */
export function SaveActions({
	dirty,
	pending,
	onDiscard,
	disabled,
	label = "Save changes",
	form,
}: {
	dirty: boolean;
	pending: boolean;
	onDiscard: () => void;
	disabled?: boolean;
	label?: string;
	form?: string;
}) {
	return (
		<>
			{dirty ? <span className="text-muted-foreground mr-auto text-xs">You have unsaved changes</span> : null}
			<Button type="button" variant="ghost" onClick={onDiscard} disabled={!dirty || pending}>
				Discard
			</Button>
			<Button type="submit" form={form} disabled={!dirty || pending || disabled}>
				{pending ? <Spinner /> : null}
				{label}
			</Button>
		</>
	);
}

export type EmailDeliveryMode = "organisation" | "smtp" | "development_mailbox" | "unavailable";

/** Explains where emails go, so nobody waits for a message that is never sent. */
export function EmailDeliveryNote({ delivery, subject }: { delivery: EmailDeliveryMode; subject: string }) {
	if (delivery === "smtp" || delivery === "organisation") return null;
	if (delivery === "development_mailbox") {
		return (
			<InfoNote>
				This is a development setup, so {subject} go to the local mailbox at{" "}
				<a href="/dev/mail" className="text-primary font-medium underline-offset-4 hover:underline">
					/dev/mail
				</a>{" "}
				instead of real inboxes.
			</InfoNote>
		);
	}
	return (
		<InfoNote>
			Email is not set up on this server, so {subject} are not sent. Ask whoever runs AttendAI to add an SMTP
			connection.
		</InfoNote>
	);
}
