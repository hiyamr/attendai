import { Button } from "@attendai/ui/components/button";
import { cn } from "@attendai/ui/lib/utils";
import { Check, Delete, ScanFace, Wifi } from "lucide-react";
import { GroupSwatch } from "@/components/app/group";
import { BrandMark } from "@/components/brand";

type Step = "ready" | "pin" | "done";

const DESCRIPTIONS: Record<Step, string> = {
	ready:
		"Example of the kiosk screen before a check-in: the session name and time, how many have checked in, a button to use a PIN and an optional button for face verification.",
	pin: "Example of the kiosk screen during a check-in: the student code 1042 has been entered and the student is typing a six digit PIN on a large keypad.",
	done: "Example of the kiosk screen after a check-in: it greets the student by first name and initial and shows that they were marked present at 15:52.",
};

/**
 * A still of the attendance kiosk, built from the same buttons and tokens as the app.
 * It is a picture, so the controls inside are inert and hidden from assistive technology;
 * the figure carries a text description instead.
 */
export function KioskScreen({ step, className }: { step: Step; className?: string }) {
	return (
		<figure className={cn("m-0", className)}>
			<p className="sr-only">{DESCRIPTIONS[step]}</p>
			<div
				aria-hidden
				inert
				className="bg-surface flex min-h-[25rem] w-full flex-col overflow-hidden rounded-lg border select-none"
			>
				<div className="flex items-center gap-2.5 border-b px-4 py-2.5 text-xs">
					<BrandMark className="size-5" />
					<span className="flex min-w-0 items-center gap-1.5 font-medium">
						<GroupSwatch colour="moss" />
						<span className="truncate">GCSE Maths, 16:00–17:00</span>
					</span>
					<span className="text-muted-foreground ml-auto inline-flex items-center gap-1">
						<Wifi className="size-3.5" />
						Online
					</span>
				</div>
				<div className="flex flex-1 flex-col items-center justify-center px-5 py-5 text-center">
					{step === "ready" ? <Ready /> : step === "pin" ? <PinEntry /> : <Done />}
				</div>
			</div>
		</figure>
	);
}

function Ready() {
	return (
		<>
			<p className="text-muted-foreground tabular text-sm">5 of 9 checked in</p>
			<p className="mt-1 text-2xl font-semibold tracking-[-0.02em] sm:text-[1.75rem]">
				Check in for GCSE Maths
			</p>
			<div className="mt-6 flex w-full max-w-[18rem] flex-col gap-2.5">
				<Button size="xl" tabIndex={-1}>
					Use PIN
				</Button>
				<Button size="xl" variant="outline" tabIndex={-1}>
					<ScanFace />
					Check in with face
				</Button>
			</div>
			<p className="text-muted-foreground mt-4 text-xs">Face check-in is optional. A PIN always works.</p>
		</>
	);
}

function PinEntry() {
	const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"];
	return (
		<div className="flex w-full max-w-[17rem] flex-col items-center">
			<p className="text-muted-foreground text-xs">
				Student code <span className="text-foreground tabular font-medium">1042</span>
			</p>
			<p className="mt-1 text-lg font-semibold tracking-[-0.02em]">Enter your PIN</p>
			<div className="mt-3 flex gap-2">
				{Array.from({ length: 6 }, (_, i) => (
					<span
						key={i}
						className={cn(
							"size-3 rounded-full border",
							i < 4 ? "border-primary bg-primary" : "border-border-strong border-dashed",
						)}
					/>
				))}
			</div>
			<div className="mt-4 grid w-full grid-cols-3 gap-1.5">
				{keys.map((key) =>
					key === "" ? (
						<span key="blank" />
					) : (
						<Button key={key} variant="outline" size="lg" className="tabular h-12 text-lg" tabIndex={-1}>
							{key === "del" ? <Delete /> : key}
						</Button>
					),
				)}
			</div>
		</div>
	);
}

function Done() {
	return (
		<>
			<span className="bg-present-soft text-present grid size-16 place-items-center rounded-full">
				<Check className="size-8" strokeWidth={2.5} />
			</span>
			<p className="mt-4 text-2xl font-semibold tracking-[-0.02em] sm:text-[1.75rem]">Welcome, Owen B.</p>
			<p className="text-muted-foreground tabular mt-1 text-sm">Marked present at 15:52</p>
		</>
	);
}
