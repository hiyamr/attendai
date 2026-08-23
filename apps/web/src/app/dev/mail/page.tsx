import { devMailbox } from "@attendai/db/schema";
import { desc } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { ENV } from "@/env.server";
import { db } from "@/services";

export const metadata: Metadata = {
	title: "Development mailbox",
	robots: { index: false, follow: false },
};

const LINK_PATTERN = /(https?:\/\/[^\s<>"']+)/g;

function linkify(text: string): ReactNode[] {
	return text.split(LINK_PATTERN).map((part, index) =>
		index % 2 === 1 ? (
			<a className="text-primary break-all underline underline-offset-2" href={part} key={index}>
				{part}
			</a>
		) : (
			part
		),
	);
}

const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium" });

export default async function DevMailPage() {
	if (ENV.NODE_ENV !== "development") notFound();

	const messages = await db.select().from(devMailbox).orderBy(desc(devMailbox.createdAt)).limit(50);

	return (
		<main className="mx-auto max-w-3xl px-4 py-10">
			<header className="mb-6">
				<h1 className="text-2xl font-semibold">Development mailbox</h1>
				<p className="text-muted-foreground mt-1 text-sm">
					Emails sent while no SMTP server is configured. Only available in development. Showing the latest{" "}
					{messages.length} of up to 50.
				</p>
			</header>

			{messages.length === 0 ? (
				<p className="border-border bg-surface text-muted-foreground rounded-md border p-6 text-sm">
					No emails yet. Password resets and invitations will appear here.
				</p>
			) : (
				<ol className="space-y-4">
					{messages.map((message) => (
						<li className="border-border bg-surface rounded-md border p-4" key={message.id}>
							<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
								<h2 className="font-medium">{message.subject}</h2>
								<time className="text-muted-foreground text-xs" dateTime={message.createdAt.toISOString()}>
									{timeFormat.format(message.createdAt)}
								</time>
							</div>
							<p className="text-muted-foreground mt-1 text-sm">
								To {message.to} · {message.category.replaceAll("_", " ")}
							</p>
							<pre className="mt-3 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">
								{linkify(message.text)}
							</pre>
						</li>
					))}
				</ol>
			)}
		</main>
	);
}
