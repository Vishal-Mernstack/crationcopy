# Leadflow CRM

A small, multi-user lead management CRM. No cloud telephony or paid software required. Use one shared Node.js server with persistent SQLite storage; employees sign in from their browsers.

## Requirements
- Node.js 24 or later, npm
- A server with a persistent writable disk (or a local PC for development). Do not deploy SQLite on an ephemeral serverless filesystem.

## Start locally

```bash
npm ci
export ADMIN_EMAIL="admin@example.com"
export ADMIN_PASSWORD="your-long-unique-password"
npm start
```

PowerShell (Windows):

```powershell
npm ci
$env:ADMIN_EMAIL="admin@example.com"
$env:ADMIN_PASSWORD="your-long-unique-password"
npm start
```

Open http://localhost:3000. The first start creates the admin, after which bootstrap environment values are not used to change their password. Set `ADMIN_NAME` optionally. Never commit passwords or the data directory.

## Workflow
1. Admin creates employee accounts in Team (minimum 12-character initial passwords).
2. Import a CSV or XLSX (first sheet). Required headers: Name, Phone. Optional: Email, Course, Source. Common variants such as Customer Name, Customer Phone, Phn No and Email ID are recognized. Import up to 20,000 rows / 10 MB per file. Invalid rows and duplicate normalized phone numbers are skipped.
3. Select rows (selection persists across pages) and assign to an employee. Initial status is Untouched.
4. Employee logs into their own account and sees current assignments only. Work lead -> Call Back, Interested, Not Interested or Converted. Remarks are required; Call Back requires a follow-up date.
5. Admin can reassign at any point; a reason is required. New employee starts Untouched with cleared follow-up; old assignment, statuses, remarks, owner and timestamps stay permanently in the admin activity timeline. Reassigning to the same employee is a no-op.
6. Performance filters use inclusive India Standard Time dates. Received/transferred counts track assignment starts/ends; worked counts distinct leads with call outcomes logged by the employee (even after transfers); attempts count individual logged outcomes; interested counts outcome events; untouched now is a live count. Daily breakdown shows actual activity dates.

## Architecture & security
Node HTTP API, static responsive web UI, SQLite WAL, transactions, immutable event triggers, version checks to prevent stale call updates, normalized phone uniqueness, server-side role checks, scrypt password hashes, expiring opaque session cookies with hashed tokens, SameSite/HttpOnly cookies, custom request header for cross-origin mutation protection, CSP and login throttling. Leads are not publicly exposed.

For production: use HTTPS behind a reverse proxy, set COOKIE_SECURE=true, keep DB_PATH on a durable encrypted volume, restrict access to the server, back up using SQLite online backup or stop the server before copying its database, set up restore testing, operational monitoring, independent security review, consent and retention controls. No automatic call recording or automated dialling is included. The phone link simply opens your device dialer. This is an MVP, not a certified production security system.

Environment: PORT (default 3000), HOST (default 0.0.0.0), DB_PATH (default data/crm.sqlite), COOKIE_SECURE=true (HTTPS).

## Tests

```bash
npm test
```

The automated tests cover import and access control, assignment resets, historical ownership, remarks, date reporting, stale writes, and sessions. No real lead or credential is included in the repository.
