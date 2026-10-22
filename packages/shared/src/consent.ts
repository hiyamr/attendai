/**
 * The notice a student reads before agreeing to face check-in. Change the version whenever the
 * wording changes: each consent record stores the version the student saw.
 */
export const CONSENT_NOTICE_VERSION = "2026-11-27";

export type ConsentNoticeSection = { title: string; body: string };

export function consentNotice(organisationName: string): ConsentNoticeSection[] {
	return [
		{
			title: "What this is",
			body: `${organisationName} uses AttendAI to take attendance. If you agree, you can check in by looking at the camera on their attendance kiosk instead of typing a PIN.`,
		},
		{
			title: "What is kept",
			body: "When a member of staff enrols you, the kiosk turns a few camera frames into a face template: a set of numbers describing your face. Photos aren't kept. The template is stored encrypted on that kiosk only. It isn't sent to the AttendAI service or shared with anyone else.",
		},
		{
			title: "It's your choice",
			body: "Face check-in is optional. Checking in with your PIN, or being marked by your tutor, counts exactly the same. Saying no, or changing your mind later, won't affect you in any way.",
		},
		{
			title: "Changing your mind",
			body: "You can withdraw at any time using this same link, or by asking a member of staff. Kiosks that are online delete your face template within a few minutes. A kiosk that has been offline deletes it as soon as it reconnects, and stops using it after 24 hours without a connection.",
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
