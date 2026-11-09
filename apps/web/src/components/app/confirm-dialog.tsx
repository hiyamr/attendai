"use client";

import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@attendai/ui/components/alert-dialog";
import { Button } from "@attendai/ui/components/button";
import { Input } from "@attendai/ui/components/input";
import { Label } from "@attendai/ui/components/label";
import { Spinner } from "@attendai/ui/components/spinner";
import { useId, useState } from "react";

import { errorMessage } from "@/lib/api";

export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	destructive,
	typeToConfirm,
	confirmDisabled,
	onConfirm,
	children,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: React.ReactNode;
	confirmLabel: string;
	destructive?: boolean;
	typeToConfirm?: string;
	/** Keeps the confirm button off until something in the dialog's own content is done. */
	confirmDisabled?: boolean;
	onConfirm: () => Promise<void> | void;
	children?: React.ReactNode;
}) {
	const [typed, setTyped] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const inputId = useId();
	const blocked = Boolean(confirmDisabled) || (typeToConfirm !== undefined && typed.trim() !== typeToConfirm);

	return (
		<AlertDialog
			open={open}
			onOpenChange={(next) => {
				if (!next) {
					setTyped("");
					setError(null);
				}
				onOpenChange(next);
			}}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>{title}</AlertDialogTitle>
					<AlertDialogDescription>{description}</AlertDialogDescription>
				</AlertDialogHeader>
				{children}
				{typeToConfirm !== undefined ? (
					<div className="space-y-1.5">
						<Label htmlFor={inputId}>
							Type <span className="font-semibold">{typeToConfirm}</span> to confirm
						</Label>
						<Input id={inputId} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
					</div>
				) : null}
				{error ? (
					<p role="alert" className="text-destructive text-sm">
						{error}
					</p>
				) : null}
				<AlertDialogFooter>
					<AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
					<Button
						variant={destructive ? "destructive" : "default"}
						disabled={blocked || pending}
						onClick={async () => {
							setPending(true);
							setError(null);
							try {
								await onConfirm();
								onOpenChange(false);
								setTyped("");
							} catch (caught) {
								setError(errorMessage(caught));
							} finally {
								setPending(false);
							}
						}}
					>
						{pending ? <Spinner /> : null}
						{confirmLabel}
					</Button>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
