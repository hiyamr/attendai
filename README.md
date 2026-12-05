<p align="center">
  <img src="apps/web/public/icon.svg" width="72" height="72" alt="AttendAI logo">
</p>

<h1 align="center">AttendAI</h1>

<p align="center">
  Open-source attendance management for tutors and training centres, with optional face check-in on the kiosk.
</p>

<p align="center">
  <a href="https://github.com/hiyamr/attendai/actions/workflows/ci.yml"><img src="https://github.com/hiyamr/attendai/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-246b51" alt="Licence: AGPL-3.0"></a>
  <img src="https://img.shields.io/badge/TypeScript-6-3178c6" alt="TypeScript 6">
  <img src="https://img.shields.io/badge/Python-3.12-3776ab" alt="Python 3.12">
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-246b51" alt="Pull requests welcome"></a>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#privacy-and-security">Privacy and security</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<br>

<a href=".github/assets/attendai-demo.mp4">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/assets/attendai-demo-poster.png">
    <source type="image/webp" srcset=".github/assets/attendai-demo.webp">
    <img src=".github/assets/attendai-demo.gif" width="960" height="540" alt="A tour of AttendAI: a learner checks in at the kiosk with a PIN and appears on the workspace dashboard. Side by side, the kiosk keeps taking check-ins while offline and the workspace receives each one when it reconnects. An illustrated head is scanned and turned into 128 numbers, encrypted on the kiosk. Last, the attendance reports.">
  </picture>
</a>

## Overview

AttendAI replaces paper registers for private tutors, tutoring centres and training providers. A laptop by the door becomes an attendance kiosk where learners check in with their face, a PIN or a tutor's help. Tutors and administrators run sessions, fix records and follow attendance trends in a shared web workspace.

Face check-in is optional, needs each learner's consent, and runs on the kiosk itself.

## Features

- **Face, PIN or tutor check-in.** Learners tap and look at the camera, or enter their code and PIN. Tutors can mark anyone from the kiosk's staff tools or the workspace.
- **Consent learners give themselves.** Staff send a link or QR code, and the learner agrees or declines on their own phone. The same link withdraws consent later.
- **Biometric data that stays local.** Face templates are encrypted on the kiosk. Sharing them with an organisation's other kiosks is opt-in and end-to-end encrypted.
- **Sessions and corrections.** Recurring timetables, late thresholds and check-in windows. Every correction needs a reason and lands in an audit log.
- **Reports.** Attendance rates, lateness, absence patterns and per-learner figures, with CSV export.
- **Organisations and roles.** Owners, administrators and tutors, with tutors limited to their own groups. One account can belong to several organisations.
- **Kiosk management.** Pair kiosks with a short code, assign them to groups, watch their sync status and revoke them without losing unsent check-ins. If a kiosk loses its connection, it saves check-ins and sends them later.

## Architecture

```mermaid
flowchart LR
  subgraph kiosk ["Kiosk laptop"]
    direction TB
    page["Kiosk page<br/>in the browser"]
    service["Attendance service<br/>Python, FastAPI"]
    local[("SQLite queue and templates<br/>key in the OS credential store")]
    page -- "127.0.0.1 only" --> service
    service --> local
  end
  subgraph server ["Server"]
    direction TB
    web["Web app and API<br/>Next.js"]
    db[("PostgreSQL")]
    web --> db
  end
  staff["Workspace<br/>tutors and administrators"] --> web
  service -- "signed roster, check-ins, heartbeat" --> web
```

- **Web app** (`apps/web`): the workspace, the kiosk page and the device API in one Next.js application backed by PostgreSQL.
- **Attendance service** (`services/vision`): runs on each kiosk laptop and listens only on `127.0.0.1`. It owns the camera, runs face detection and recognition with OpenCV, keeps unsent check-ins and encrypted templates in SQLite, and syncs in the background.
- **Trust:** the server signs every roster and offline allowance with Ed25519, and the kiosk rejects anything it can't verify.

## Technology

|               |                                                              |
| ------------- | ------------------------------------------------------------ |
| Web           | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui  |
| Data and auth | PostgreSQL, Drizzle ORM, Better Auth                         |
| Kiosk service | Python 3.12, FastAPI, OpenCV (YuNet and SFace), SQLite       |
| Tooling       | pnpm, Turborepo, Biome, Vitest, Playwright, uv, Ruff, pytest |

## Getting started

You need Node.js 22 or newer with pnpm (`corepack enable`), [uv](https://docs.astral.sh/uv/) and Docker. A webcam is only needed to try face check-in.

```sh
git clone https://github.com/hiyamr/attendai.git
cd attendai
pnpm install
pnpm bootstrap
pnpm dev
```

`pnpm bootstrap` runs once. It writes `apps/web/.env` with generated development secrets, installs the attendance service, downloads and verifies the face models, and starts a seeded PostgreSQL database in Docker. `pnpm dev` then starts the web app at [http://localhost:3001](http://localhost:3001) and the attendance service on port 8765.

The seed creates fictional organisations with these accounts, for local development only. They all use the password `attendai-demo-2026`.

| Account                 | Role                                |
| ----------------------- | ----------------------------------- |
| `owner@northfield.test` | Owner of the main demo organisation |
| `admin@northfield.test` | Administrator                       |
| `tutor@northfield.test` | Tutor, limited to their own groups  |
| `owner@riverside.test`  | Owner of a separate organisation    |

To try the kiosk, open **Devices**, choose **Pair a device**, then open [http://localhost:3001/kiosk](http://localhost:3001/kiosk) on the same computer and enter the code. Development emails, such as invitations and consent links, appear at [http://localhost:3001/dev/mail](http://localhost:3001/dev/mail).

<details>
<summary>Manual setup</summary>

Create `apps/web/.env`. [`apps/web/.env.schema`](apps/web/.env.schema) documents every variable.

| Variable             | Notes                                                                               |
| -------------------- | ----------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET` | At least 32 random characters                                                       |
| `BETTER_AUTH_URL`    | `http://localhost:3001` in development                                              |
| `DATABASE_URL`       | `postgres://postgres:password@localhost:5432/attendai` matches the bundled database |
| `DEVICE_SIGNING_KEY` | Ed25519 private key, PKCS#8 DER, base64 encoded                                     |
| `SMTP_URL`           | Optional platform mail server. Organisations can also set their own in Settings     |

Then run each step yourself:

```sh
pnpm env:generate                       # typed environment files
pnpm --filter @attendai/vision setup    # Python packages and face models
pnpm db:start                           # PostgreSQL in Docker
pnpm db:migrate
pnpm db:seed                            # optional demonstration data
pnpm dev:web                            # web app on port 3001
pnpm dev:vision                         # attendance service on port 8765, in a second terminal
```

The attendance service reads optional settings from `services/vision/.env`. See [`services/vision/.env.example`](services/vision/.env.example).

</details>

## Development

| Command            | What it does                                                 |
| ------------------ | ------------------------------------------------------------ |
| `pnpm dev`         | Database, web app and attendance service together            |
| `pnpm lint`        | Biome and Ruff                                               |
| `pnpm check-types` | TypeScript and mypy                                          |
| `pnpm test`        | All unit and integration tests, including the Python service |
| `pnpm test:e2e`    | Playwright end-to-end tests                                  |
| `pnpm build`       | Production build                                             |
| `pnpm db:generate` | Create a migration after changing the Drizzle schema         |

<details>
<summary>Repository layout</summary>

```text
apps/web          Next.js workspace, kiosk page and API
packages/db       Drizzle schema, migrations and the local PostgreSQL setup
packages/shared   Attendance rules, permissions and device contracts
packages/ui       Shared components and design tokens
services/vision   Attendance service: camera, recognition, check-in queue and sync
```

</details>

## Privacy and security

Face check-in is optional. It only works for learners with recorded consent, and PIN or tutor check-in always works instead. The camera opens only when someone taps to check in or staff start an enrolment, and no photos or video are kept. Face templates are encrypted on the kiosk with a key held in the operating system's credential store. Withdrawing consent deletes a learner's face data from every kiosk at its next sync.

<details>
<summary>How biometric data is handled</summary>

- A template is a short list of numbers computed from a few camera frames. It's encrypted with AES-256-GCM, and the key never leaves the operating system's credential store (Windows Credential Manager, macOS Keychain or Secret Service on Linux). The service won't start without one.
- Recognition only compares against learners who are expected at the open session, have consented and are enrolled.
- Consent comes from the learner's own answer on their consent link, or from staff recording a signed paper form. Each record keeps the version of the notice the learner saw.
- With sharing between kiosks switched on, each template key is sealed to an approved kiosk's own X25519 key. The server keeps the encrypted copy but doesn't hold the key to open it. Sharing is off by default and needs the learner's separate agreement.

</details>

<details>
<summary>When a kiosk loses its connection</summary>

Check-ins are written to the kiosk's local queue before success is shown, and sent once the connection is back. Two limits apply in the meantime:

- **Offline allowance.** The kiosk keeps taking check-ins for 72 hours without a connection by default. Organisations can change this per kiosk, up to 14 days.
- **Consent validation.** Face check-in pauses after 24 hours without confirming consent with the server, and the kiosk deletes all face data after 7 days. PIN and tutor check-in carry on within the offline allowance.

</details>

<details>
<summary>Accounts, devices and data</summary>

- Organisation data is linked with composite foreign keys, so the database itself rejects references between organisations, and every query is scoped to the member's organisation.
- PINs and staff passphrases are stored as argon2id hashes, with lockouts after repeated wrong entries.
- Kiosks only receive the roster for their own groups. Staff open the kiosk's staff tools with their own staff ID and passphrase, five minutes at a time, and privileged kiosk actions are logged with who did them.
- Organisations choose how long attendance events and audit entries are kept, and apply the clean-up from Settings.

</details>

### Known limitations

- Face check-in is experimental and intended for consenting adults. Its accuracy hasn't been measured.
- The optional head-turn liveness check is experimental and doesn't protect against spoofing.
- AttendAI hasn't been assessed against GDPR or any other data protection law. Carry out a data protection impact assessment before using face check-in.
- Only Windows has been tested. macOS and Linux are supported in the code but unverified.
- Keys are protected by the operating system's credential store, not by hardware such as a TPM.

To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Contributing

Bug reports, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, conventions and the checks to run.

## Licence

AttendAI is licensed under the [GNU Affero General Public License v3.0](LICENSE). The face models it downloads have their own licences, listed in [`services/vision/models/LICENSES.md`](services/vision/models/LICENSES.md).
