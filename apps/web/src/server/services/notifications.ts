import { member, notification, user, userPreference } from "@attendai/db/schema";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";

import { ENV } from "@/env.server";
import { db, sendEmail } from "@/services";

import type { MemberContext } from "../context";

type Kind = "review_queue" | "device" | "member";

const PREFERENCE: Record<
	Kind,
	{ inApp: keyof typeof userPreference.$inferSelect; email: keyof typeof userPreference.$inferSelect | null }
> = {
	review_queue: { inApp: "inAppReviewQueue", email: "emailReviewQueue" },
	device: { inApp: "inAppDeviceChanges", email: "emailDeviceChanges" },
	member: { inApp: "inAppMemberChanges", email: null },
};

/** Notifies owners and administrators according to each person's notification preferences. */
export async function notifyAdmins(
	organizationId: string,
	message: { kind: Kind; title: string; body?: string; href?: string },
) {
	const recipients = await db
		.select({ userId: user.id, email: user.email, name: user.name, prefs: userPreference })
		.from(member)
		.innerJoin(user, eq(user.id, member.userId))
		.leftJoin(userPreference, eq(userPreference.userId, user.id))
		.where(and(eq(member.organizationId, organizationId), inArray(member.role, ["owner", "admin"])));
	const pref = PREFERENCE[message.kind];
	for (const recipient of recipients) {
		const inApp = recipient.prefs ? Boolean(recipient.prefs[pref.inApp]) : true;
		const email = pref.email ? (recipient.prefs ? Boolean(recipient.prefs[pref.email]) : true) : false;
		if (inApp) {
			await db.insert(notification).values({
				organizationId,
				userId: recipient.userId,
				kind: message.kind,
				title: message.title,
				body: message.body ?? null,
				href: message.href ?? null,
			});
		}
		if (email) {
			const link = message.href ? `${ENV.BETTER_AUTH_URL}${message.href}` : ENV.BETTER_AUTH_URL;
			await sendEmail({
				to: recipient.email,
				subject: message.title,
				category: "notification",
				organizationId,
				text: `${message.title}\n\n${message.body ?? ""}\n\n${link}`,
				html: `<p>${escapeHtml(message.title)}</p><p>${escapeHtml(message.body ?? "")}</p><p><a href="${link}">Open AttendAI</a></p>`,
			}).catch(() => undefined);
		}
	}
}

function escapeHtml(value: string) {
	return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export async function listNotifications(ctx: MemberContext) {
	return db
		.select()
		.from(notification)
		.where(and(eq(notification.userId, ctx.userId), eq(notification.organizationId, ctx.organizationId)))
		.orderBy(desc(notification.createdAt))
		.limit(30);
}

export async function markNotificationsRead(ctx: MemberContext, ids?: string[]) {
	const where = [
		eq(notification.userId, ctx.userId),
		eq(notification.organizationId, ctx.organizationId),
		isNull(notification.readAt),
	];
	if (ids?.length) where.push(inArray(notification.id, ids));
	await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(and(...where));
}
