/**
 * The notice a student reads before agreeing to face check-in. Change the version whenever the
 * wording changes: each consent record stores the version the student saw.
 */
export const CONSENT_NOTICE_VERSION = "2026-11-27";

/** The notice shown when the organisation shares templates between its kiosks. */
export const CONSENT_NOTICE_SHARING_VERSION = "2026-12-04-sharing";

export function noticeVersion(sharingOffered: boolean): string {
	return sharingOffered ? CONSENT_NOTICE_SHARING_VERSION : CONSENT_NOTICE_VERSION;
}

export type ConsentNoticeSection = { title: string; body: string };

export function consentNotice(
	organisationName: string,
	options: { sharing?: boolean } = {},
): ConsentNoticeSection[] {
	const sharing = options.sharing ?? false;
	return [
		{
			title: "What this is",
			body: `${organisationName} uses AttendAI to take attendance. If you agree, you can check in by looking at the camera on their attendance kiosk instead of typing a PIN.`,
		},
		{
			title: "What is kept",
			body: sharing
				? "When a member of staff enrols you, the kiosk turns a few camera frames into a face template: a set of numbers describing your face. Photos aren't kept. The template is stored encrypted on that kiosk. It isn't shared with anyone outside the organisation."
				: "When a member of staff enrols you, the kiosk turns a few camera frames into a face template: a set of numbers describing your face. Photos aren't kept. The template is stored encrypted on that kiosk only. It isn't sent to the AttendAI service or shared with anyone else.",
		},
		...(sharing
			? [
					{
						title: "Using it on other kiosks (optional)",
						body: `If you also tick the box for this, you only need to enrol once: your template is copied to the other attendance kiosks ${organisationName} has approved, and each one keeps it only while you're expected at a session there. It's encrypted on the kiosk before it's sent, and only those kiosks hold the key. AttendAI's servers pass it on and keep an encrypted copy for new kiosks. They don't hold the key, so the copy can't be opened from the server's stored data. If you don't tick it, your template stays on the kiosk that enrolled you.`,
					},
				]
			: []),
		{
			title: "It's your choice",
			body: "Face check-in is optional. Checking in with your PIN, or being marked by your tutor, counts exactly the same. Saying no, or changing your mind later, won't affect you in any way.",
		},
		{
			title: "Changing your mind",
			body: sharing
				? "You can withdraw, or stop using it on other kiosks, at any time using this same link or by asking a member of staff. The copy kept for other kiosks is deleted straight away. Kiosks that are online delete your template within a few minutes. A kiosk that has been offline deletes it as soon as it reconnects, and stops using it after 24 hours without a connection."
				: "You can withdraw at any time using this same link, or by asking a member of staff. Kiosks that are online delete your face template within a few minutes. A kiosk that has been offline deletes it as soon as it reconnects, and stops using it after 24 hours without a connection.",
		},
		{
			title: "How long it's kept",
			body: `Until you withdraw, leave ${organisationName}, or a kiosk goes a week without connecting, whichever comes first.`,
		},
		{
			title: "Who is responsible",
			body: `${organisationName} decides how attendance is recorded and is responsible for your data. AttendAI provides the software. To ask about your data or your rights, contact ${organisationName}.`,
		},
		{
			title: "Good to know",
			body: "Face check-in is still being developed. It can sometimes fail to recognise you, so your PIN always works as well. It is only for people aged 18 or over.",
		},
	];
}
