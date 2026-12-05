# Security policy

AttendAI handles attendance records, consent decisions and, for learners who opt in, face templates. Reports of security problems are very welcome, and we'd much rather hear about something than have it stay hidden.

## Reporting a vulnerability

Please don't report security problems in public issues, discussions or pull requests.

Use GitHub's private vulnerability reporting: open the repository's **Security** tab and choose **Report a vulnerability**. That creates a private advisory that only you and the maintainers can see.

If that option isn't available, open an issue that asks for a private contact method without describing the problem, and a maintainer will follow up.

A useful report includes:

- what the problem is and where it is (file, endpoint or screen)
- the steps or a minimal proof of concept to reproduce it
- what an attacker could do with it
- the commit or version you tested

Test against your own local installation with the seeded demonstration data. Don't test against anyone else's deployment, and don't access, keep or share data that isn't yours.

## What we're most interested in

- **Authentication and sessions:** sign-in, password reset, invitations and session handling.
- **Authorisation and roles:** tutors reaching other groups' students, or any role doing more than its permissions allow.
- **Organisation isolation:** reading or changing another organisation's data.
- **Biometric data:** face templates leaving a kiosk unencrypted, surviving consent withdrawal or deletion, or being readable by the server when sharing between kiosks is on.
- **Consent:** enrolling or using face data without valid consent, or consent links that can be guessed or reused.
- **Device pairing and trust:** pairing without a valid code, rosters or grants a kiosk accepts without a valid server signature, and revoked devices that keep working.
- **The kiosk's local service:** other websites or local programs calling it, token or scope bypasses, and replayed staff grants.
- **Offline synchronisation:** duplicated, altered or injected attendance events, and clock manipulation that gets past the checks.
- **Encryption and key handling:** weaknesses in how data keys, PIN verifiers and stored mail server passwords are protected.

Face recognition accuracy and liveness detection are documented limitations rather than vulnerabilities, but reports showing that they can be bypassed in a specific, reproducible way are still useful.

## Supported versions

Security fixes go into the latest release and the `main` branch. Older releases aren't patched, so upgrade to the latest one.

## Disclosure

We'll confirm we've received your report, work with you on a fix, and agree on when the details can be made public. Please give us a reasonable chance to fix the problem before you disclose it. We're happy to credit you in the advisory unless you'd rather stay anonymous.
