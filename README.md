# Blackpug replacement software
Team: Sam Tilly

Currently in Scouting, a software called Blackpug is used for event management, as well as merit badge completion tracking at those events. This software will be based on those already existing features, as well as adding in a few new ones. The merit badge counselors, in the new software, will be able to put in a lesson plan so inputting daily progress at camp is easier for them, for example. The information will be stored on a remote device which the software will pull from to display to the users. There will also be different accounts that this software can work with, a parent account to register attendees for events, a merit badge counselor account to track participant progress towards achievements, and an event administrator account who has the ability to make changes regarding events and their requirements.

## Trailhead

Trailhead is the browser-based implementation of the Blackpug substitute specified in the CS445 SRS, system models, architecture worksheet, and story-to-spec worksheet. It supports current browsers on Windows and mobile. It uses Node.js 22.22.1 or newer in the 22 series, or Node.js 24 and later. It uses the built-in SQLite module, with no packages to install.

### Run the sample workflow

From the repository root with a supported Node.js version:

```sh
DEMO_MODE=1 npm start
```

In Windows PowerShell, set `$env:DEMO_MODE = '1'` before running `npm start`. Open `http://localhost:3000` on the computer running the server. Use **Switch demo role** to explore the three sample accounts. The demo uses a separate database in `.data/demo` and contains fictional Scouts and illustrative requirements.

- **Parent or adult leader** — Use **My Scouts** to create Scout profiles. Search **Events**, register a Scout, then enroll in published classes. Use **Advancement** to check progress and counselor comments. Before the event begins, cancel or switch published classes. After the event begins, contact the administrator.
- **Counselor** — Open an assigned class to manage its roster, edit its lesson plan, record daily attendance, and mark individual requirements. Mark all present or complete a selected requirement for Scouts present on the chosen date. The attendance date is shown in UTC.
- **Administrator** — Create and publish an event, manage its roster, record event attendance, and enroll on-site participants. Import a merit badge, schedule it within the event, select its displayed requirements, and optionally assign a counselor. Drafts can be saved manually or edited with opt-in autosave. Publication requires a capacity of at least 10. Back-to-back classes are allowed.

### Share Scout records

Adding a profile under **My Scouts** keeps it private until you register the Scout for an event. Event administrators and assigned counselors can then see the roster. Parents can see the number enrolled and the class capacity, plus advancement and comments for Scouts linked to their own account.

An administrator can register an existing Scout using **Register with code** on the event roster. The parent generates the code with **Share registration code** under **My Scouts**. If the administrator already added an on-site Scout, they can generate a **Parent link code** from that Scout’s roster row. The parent enters it under **My Scouts → Link a Scout** to connect the existing record, including class enrollments and progress. Share codes privately. They expire after 24 hours and can be used once.

### Run with real accounts

Start without `DEMO_MODE`. Parent and leader accounts can sign up. Set a strong, private `ADMIN_SIGNUP_CODE` on the server to enable administrator registration. Administrators create counselor accounts from **Counselors** and share the username and password privately. Counselor usernames are case-insensitive. Administrators can change the name or username, reset the password, or delete an account. A password reset or deletion ends the counselor’s existing sessions. Deletion unassigns their classes and preserves class plans and Scout records.

After upgrading from email-based counselor accounts, open **Counselors → Edit** for each row marked **Username required** and set a username. Counselors can then sign in with the username and their existing password, or with a new password if you reset it. Existing class assignments stay linked to the account. The old `COUNSELOR_SIGNUP_CODE` setting can be removed.

An event is managed by its creator, and counselors can edit only their assigned classes. On-site participant records created by an administrator are event roster records. Parents and leaders see progress linked to Scout profiles registered through their own accounts.

For a shared deployment, configure `TLS_CERT` and `TLS_KEY` with PEM file paths or deploy behind an HTTPS reverse proxy and set `SECURE_COOKIES=1`. The listener defaults to `127.0.0.1:3000`. Set `HOST` and `PORT` as needed. `DATA_DIR` can point to a private persistent directory for the centralized database. Trailhead encrypts database contents with AES-256-GCM and hashes passwords with scrypt. For a shared deployment, supply `DATA_KEY` as a managed secret of 64 hexadecimal characters. For local runs Trailhead creates a private key file alongside the database. Back up the database and keep a recoverable copy of its key separately.

Use **Badge Catalog → Import requirements** to copy the current numbered requirements from an official Scouting America merit badge page, one requirement per line in `number | text` format. Trailhead records the official URL and import date. To use updated requirements, import the new version and use it for future classes. Existing classes retain the version they were scheduled with.

### Validate

Run `npm test` from the repository root. Tests exercise account permissions, the minimum capacity and schedule boundaries, registration and switching, attendance and advancement, and encrypted persistence across a restart.

For a remote server with Cloudflare Tunnel, follow the [Cloudflare Tunnel deployment guide](docs/cloudflare-tunnel.md).
