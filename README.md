# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a neighborhood tool-lending board. Neighbors list tools, request to borrow each
other's tools for a date range, approve or decline requests on their own tools, and mark loans
as returned. n8n sends the email notifications and the daily overdue reminders, and records what
it did back in the app.

It runs entirely on your machine, free of charge: Next.js, Clerk (free development instance),
a local Convex deployment, and n8n + Mailpit in Docker. Every email LendLoop sends lands in a
local Mailpit inbox, so the app never emails real addresses. (Clerk's own sign-up verification
codes are a separate matter; use Clerk test addresses as described in the
[demo walkthrough](#demo-walkthrough).)

![Public landing page](docs/screenshots/public-page.png)

| Owner's incoming requests with automation activity | Admin view: automation failures |
|---|---|
| ![Incoming requests with activity](docs/screenshots/incoming-activity.png) | ![Admin automation failures](docs/screenshots/admin-failures.png) |

Contents: [Features](#features) · [Architecture](#architecture) · [Local setup](#local-setup) ·
[Environment variables](#environment-variables) · [Demo walkthrough](#demo-walkthrough) ·
[Security and data minimization](#security-and-data-minimization) ·
[Reliability](#reliability-and-error-handling) · [Testing](#testing) ·
[Production changes](#what-i-would-change-for-production) · [Known limitations](#known-limitations)

## Features

- **Public page** (`/`): tagline, read-only list of available tools (name and category only),
  "Sign in to lend or borrow" button wired to Clerk.
- **Signed-in app**: `/tools` (all tools with availability and Trusted Lender badges, category
  filter, request form), `/my/listings` (create, edit, delete), `/my/requests` (status, cancel,
  activity), `/my/incoming` ("Incoming requests": approve, decline, mark returned, activity).
- **Admin** (`/admin`): remove any listing, view all loans, toggle Trusted Lender, and see
  failed automations (outbox deliveries that ran out of retries and failed n8n workflows).
- **Automations** (n8n): request notifications, daily overdue reminders, and an error workflow.
  Each loan shows its recent automation activity, e.g. "Reminder sent 2 days ago".

### Lending rules

These are my calls where the brief left room. They are enforced in Convex and covered by tests.

- You can't request your own tool. `startDate` must be today or later (UTC), `endDate` on or
  after `startDate`, and a loan lasts at most 30 days (inclusive).
- A borrower can't hold two overlapping pending/approved requests for the same tool.
- Approving fails if the dates overlap a loan that is already approved for that tool. Other
  overlapping pending requests stay pending, and the owner can decline them.
- An owner may approve a pending request even after its start date has passed (the borrower may
  have picked the tool up already), but not once its end date has passed: that would create a
  loan that is overdue before the tool changed hands. Such a request shows as **Expired** and
  only Decline (owner) or Cancel (borrower) is offered. Nothing expires automatically.
- Only the borrower can cancel, and only while pending. Only the owner can approve, decline and
  mark returned.
- "Available" means: not removed, and no approved, un-returned loan that has started. Overdue
  means: approved, `endDate` before today (UTC), not returned. Request badges follow the same
  rule: an approved loan reads **Approved** until its start date, **On loan** from then on, and
  **Overdue** after its end date.
- An owner can't delete a tool that has an approved loan. Deleting (by the owner or an admin)
  is a soft delete (`removedAt`), so loan history stays intact. Pending requests on a removed
  tool are declined, and their borrowers are notified. When an admin removes a tool, approved
  loans that haven't started yet are declined and notified the same way. A loan already under
  way stays approved, so the owner can still mark it returned.

## Architecture

```mermaid
flowchart LR
  subgraph Host["Your machine"]
    Browser["Browser<br/>Next.js App Router UI<br/>:3000"]
    Convex["Convex local backend<br/>:3210 API · :3211 HTTP actions"]
  end
  subgraph Docker["docker compose (ports bound to 127.0.0.1)"]
    N8N["n8n :5678"]
    Mailpit["Mailpit<br/>:1025 SMTP · :8025 inbox"]
  end
  Clerk["Clerk (hosted dev instance)"]

  Browser -- "sign in" --> Clerk
  Browser -- "queries / mutations<br/>with Clerk session JWT" --> Convex
  Convex -- "outbox → signed POST<br/>/webhook/lendloop-request-events" --> N8N
  N8N -- "signed GET /overdue-loans<br/>signed POST /automation-events" --> Convex
  N8N -- "SMTP" --> Mailpit
```

- **Next.js** renders the UI. The browser talks to Convex directly through the Convex React
  client, which attaches the Clerk session token (`ConvexProviderWithClerk`). `proxy.ts` sends
  signed-out visitors of `/tools`, `/my/*` and `/admin` to sign-in. That is a UX gate only.
- **Convex** holds all data and all backend logic. It verifies the Clerk JWT
  (`convex/auth.config.ts`, issuer `CLERK_JWT_ISSUER_DOMAIN`, application ID `convex`), and
  every public function checks authorization itself.
- **Convex → n8n**: a mutation that creates or changes a request writes an `outbox` row in the
  same transaction and schedules an internal action that POSTs a signed, minimized payload to
  n8n (`convex/outbox.ts`).
- **n8n → Convex**: n8n runs in Docker and reaches the Convex HTTP actions at
  `http://host.docker.internal:3211` (`convex/http.ts`). Both directions use the same
  HMAC-SHA256 scheme.
- **Mailpit** catches every email. n8n reaches it at `mailpit:1025` inside the compose network.

### Request notification sequence

```mermaid
sequenceDiagram
  autonumber
  participant U as Borrower (browser)
  participant C as Convex
  participant N as n8n
  participant M as Mailpit
  U->>C: requests.create (Clerk JWT)
  C->>C: insert borrowRequest + outbox row (one transaction), schedule deliver
  C->>N: POST /webhook/lendloop-request-events<br/>X-LendLoop-Timestamp, X-LendLoop-Signature
  N->>N: verify HMAC + 5-min window, validate payload
  N-->>C: 200 accepted (outbox row → sent)
  N->>N: skip if this eventId was already seen (dedupe)
  N->>M: email to the tool owner (SMTP)
  N->>C: signed POST /automation-events<br/>{ idempotencyKey: "notify:{eventId}", type: "notification_sent" }
  C-->>N: 201 created (200 duplicate on retry)
  Note over C: owner's Incoming requests view shows "Notification sent"
```

The overdue reminder runs the other way: n8n's daily schedule (08:00 UTC) sends a signed GET to
`/overdue-loans`, emails each borrower, and after each email POSTs `reminder_sent` with the key
`reminder:{requestId}:{YYYY-MM-DD}`. Convex leaves out loans already reminded that day.

### Repository layout

```
app/, components/, lib/   Next.js UI (App Router), shared client helpers
convex/                   schema, functions, auth helpers (lib/auth.ts), signing (lib/signing.ts),
                          outbox, HTTP actions (http.ts), tests (*.test.ts)
n8n/workflows/            exported workflows (secret-free): request-notification, overdue-reminders, error-handler
n8n/credentials/          the "Mailpit SMTP" credential definition (no secret: Mailpit needs no login)
scripts/                  check-workflows.mjs (secret scanner, runs in CI), export-workflows.mjs
docker-compose.yml        n8n + Mailpit
.github/workflows/ci.yml  typecheck, lint, test, workflow secret scan
docs/screenshots/         README screenshots
```

## Local setup

Commands are written for bash (Git Bash on Windows, macOS, Linux). PowerShell differences are
noted where they matter.

### 1. Prerequisites

- Node.js 22 and npm
- Docker with Compose v2 (Docker Desktop on Windows/macOS)
- A free [Clerk](https://clerk.com) account. No Convex account is needed (see step 4).
- Free ports: 3000 (Next.js), 3210/3211 (Convex; its local dashboard uses 6790), 5678 (n8n),
  1025/8025 (Mailpit)

```bash
git clone <this-repo> lendloop
cd lendloop
npm ci
cp .env.local.example .env.local
cp .env.example .env
```

### 2. Clerk

1. In the Clerk dashboard, create an application (email sign-in is enough; every user needs an
   email address, because LendLoop uses it for notifications and admin promotion).
2. Activate the Convex integration: open the
   [Convex integration page](https://dashboard.clerk.com/apps/setup/convex) for your app and click
   **Activate Convex integration**. This makes
   Clerk issue session tokens Convex accepts (`aud: "convex"`) and shows your **Frontend API URL**
   (e.g. `https://your-app-12.clerk.accounts.dev`). You need it in step 4 as
   `CLERK_JWT_ISSUER_DOMAIN`.
3. Add the profile claims to the session token: on the **Sessions** page, edit **Customize
   session token** and paste:

   ```json
   {
     "email": "{{user.primary_email_address}}",
     "name": "{{user.full_name}}"
   }
   ```

   Convex reads `email` (required: sign-in without it is rejected) and `name` (for greetings;
   falls back to the email's local part). Extra claims such as `given_name` / `family_name` do
   no harm, but the code doesn't read them.
4. **API keys**: copy the publishable key and the secret key into `.env.local`
   (`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`).

### 3. Secrets for the automation stack

Generate one shared webhook secret and an n8n encryption key, and put them in `.env`:

```bash
openssl rand -hex 32   # -> LENDLOOP_WEBHOOK_SECRET (in .env, and in Convex in step 4)
openssl rand -hex 32   # -> N8N_ENCRYPTION_KEY
```

No openssl? `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
Leave `CONVEX_HTTP_URL` and `ADMIN_ALERT_EMAIL` at their defaults unless you have a reason.

### 4. Convex (local deployment)

```bash
CONVEX_AGENT_MODE=anonymous npx convex dev
```

PowerShell: `$env:CONVEX_AGENT_MODE="anonymous"; npx convex dev`

This starts a local Convex backend on ports 3210/3211 as a child process (keep this terminal
open), with no Convex login. The app reaches it at `http://127.0.0.1:3210`, but the backend
listens on all interfaces (see [network exposure](#security-and-data-minimization)). Data lives in `.convex/` in the repo (git-ignored). It writes
`CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CONVEX_SITE_URL` to `.env.local`.

Alternative: plain `npx convex dev` asks you to log in to Convex and creates a local deployment
tied to your account. Before using it, delete the `CONVEX_DEPLOYMENT=anonymous:anonymous-agent`
line that `.env.local.example` presets (otherwise the CLI targets the anonymous deployment).
`convex dev` writes the new value. Everything below works the same.

On the first run the push stops with *"Environment variable CLERK_JWT_ISSUER_DOMAIN is used in
auth config file but its value was not set"*. Leave `convex dev` running and set the Convex
environment variables from a second terminal. `convex dev` retries the push when they change.

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-app-12.clerk.accounts.dev
npx convex env set LENDLOOP_WEBHOOK_SECRET <same value as in .env>
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-request-events
```

Once `.env.local` contains `CONVEX_DEPLOYMENT`, the CLI commands pick the deployment from it. If a
command asks you to log in anyway, prefix it with `CONVEX_AGENT_MODE=anonymous`.

### 5. Next.js

```bash
npm run dev
```

Open http://localhost:3000. Keep this terminal open too.

### 6. n8n and Mailpit

```bash
docker compose up -d
docker compose ps        # wait until both services are "healthy" (n8n takes ~30 s)
```

1. Open http://localhost:5678 and create the n8n owner account. It is local to your n8n
   container, so any name, email and password will do.
2. Import the SMTP credential and the three workflows, then publish (activate) them. The repo's
   `n8n/` folder is mounted read-only into the container at `/opt/lendloop/n8n`.

   ```bash
   export MSYS_NO_PATHCONV=1   # Git Bash only: stops /opt/... being rewritten to a Windows path
   docker compose exec n8n n8n import:credentials --input=/opt/lendloop/n8n/credentials/mailpit-smtp.json
   docker compose exec n8n n8n import:workflow --separate --input=/opt/lendloop/n8n/workflows
   docker compose exec n8n n8n publish:workflow --id=LendLoopErrors01
   docker compose exec n8n n8n publish:workflow --id=LendLoopNotify01
   docker compose exec n8n n8n publish:workflow --id=LendLoopRemind01
   docker compose exec n8n n8n list:workflow --active=true
   ```

   The last command should list all three workflows. PowerShell: skip the `export` line.

   Notes:
   - Importing deactivates a workflow that already exists, so always publish after importing.
     Re-running the import with the same ids is safe (it updates in place).
   - The credential is named **Mailpit SMTP** (host `mailpit`, port 1025, no TLS, no login). The
     workflows refer to it by id, so nothing needs to be selected in the UI.
   - The error workflow is wired through each workflow's `settings.errorWorkflow`, so there is no
     separate step.
   - The workflows read `LENDLOOP_WEBHOOK_SECRET`, `CONVEX_HTTP_URL` and `ADMIN_ALERT_EMAIL` from
     the container environment (`.env` via `docker-compose.yml`). They hold no secrets
     themselves.

3. Mailpit's inbox is at http://localhost:8025.

To edit a workflow: change it in the n8n UI, then run `node scripts/export-workflows.mjs`
(exports through the CLI and keeps only the portable fields, see the script header) and
`node scripts/check-workflows.mjs` (secret scan).

### 7. Make yourself admin

Sign in at http://localhost:3000 and open the app (for example `/tools`) once, so that your
`users` row exists. Then:

```bash
npx convex run admin:promote '{"email":"you@example.com"}'
```

Windows PowerShell 5.1 strips the inner quotes, so escape them there: `npx convex run admin:promote '{\"email\":\"you@example.com\"}'`.
(PowerShell 7.3+ takes the bash form as is.) `admin:promote` is an internal mutation: the CLI can run it, clients cannot. Reload the app and
an **Admin** link appears.

## Environment variables

`.env.local.example` and `.env.example` hold placeholders only. All `.env*` files except the
examples are git-ignored.

| Variable | Lives in | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` (Next.js) | Clerk publishable key (public by design) |
| `CLERK_SECRET_KEY` | `.env.local` (Next.js) | Clerk secret key, used server-side by `@clerk/nextjs` (**secret**) |
| `CONVEX_DEPLOYMENT` | `.env.local`, written by `npx convex dev` | Which deployment the Convex CLI targets |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local`, written by `npx convex dev` | Convex API URL for the browser client (`http://127.0.0.1:3210`) |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local`, written by `npx convex dev` | Convex HTTP actions URL. Not read by the app |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env (`npx convex env set`) | Clerk Frontend API URL. Convex validates session JWTs against it |
| `LENDLOOP_WEBHOOK_SECRET` | Convex env **and** `.env` | Shared HMAC-SHA256 secret for both directions. Must be identical in both (**secret**) |
| `N8N_WEBHOOK_URL` | Convex env | Where the outbox POSTs: `http://localhost:5678/webhook/lendloop-request-events` |
| `N8N_ENCRYPTION_KEY` | `.env` (docker compose → n8n) | Encrypts credentials in n8n's database. Keep it stable (**secret**) |
| `CONVEX_HTTP_URL` | `.env` (docker compose → n8n) | How n8n reaches Convex HTTP actions: `http://host.docker.internal:3211` |
| `ADMIN_ALERT_EMAIL` | `.env` (docker compose → n8n) | Recipient of error-workflow alerts (default `admin@lendloop.local`, lands in Mailpit) |

`docker-compose.yml` also sets these n8n options. They are **for local development only**:

- `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` lets workflow expressions read `$env`. n8n has no
  per-variable allow-list, so this exposes the whole container environment to anyone who can
  edit workflows (see production changes).
- `N8N_SECURE_COOKIE=false`: n8n is served over plain http on localhost.
- `NODE_FUNCTION_ALLOW_BUILTIN=crypto`: Code nodes may `require('crypto')` (HMAC and
  `timingSafeEqual`) and nothing else.

The compose file refuses to start if a required secret is missing, but it can't tell a
placeholder from a real value. Replace the placeholders.

## Demo walkthrough

Use two browsers, or two browser profiles, so you can be signed in as two users at once:
**Owner** and **Borrower**. Each needs its own Clerk account. Clerk development instances
still email a verification code at sign-up, so use Clerk **test addresses** unless you want codes
in your real inbox: any address with the `+clerk_test` subaddress, such as
`alice+clerk_test@example.com` and `bob+clerk_test@example.com`, verified with the code
**`424242`**. Clerk sends no email to these while test mode is on (the default for development
instances; see [Clerk's testing docs](https://clerk.com/docs/guides/development/testing/test-emails-and-phones)).
Keep Mailpit (http://localhost:8025) open in a third tab.

Who gets which LendLoop email:

| Event | When | Email goes to |
|---|---|---|
| `request_created` | Borrower sends a request | Owner |
| `request_approved` | Owner approves | Borrower |
| `request_declined` | Owner declines, or the tool is removed while the request is pending (or, by an admin, before an approved loan starts) | Borrower |
| `request_cancelled` | Borrower cancels a pending request | Owner |
| `request_returned` | Owner marks the loan returned | Borrower (receipt) |
| overdue reminder | Daily schedule, for each overdue loan not yet reminded today | Borrower |

1. **Public page.** Signed out, open http://localhost:3000. It shows the tagline, the available
   tools (name and category only) and "Sign in to lend or borrow".
2. **List a tool.** As Owner: sign in, go to **My listings → List a tool**, and fill in name,
   category, condition and description. The public page updates live.
3. **Request it.** As Borrower: go to **Tools**, optionally filter by category, and request the
   tool for a date range starting today or later.
4. **Owner is notified.** Mailpit shows "New borrow request for your …" addressed to Owner.
   Owner's **Incoming requests** view shows the request. Expand **Activity** to see "Notification sent".
5. **Approve.** As Owner: approve. Mailpit shows the approval email to Borrower, and Borrower's
   **My requests** activity shows "Notification sent". The badge reads **Approved** until the
   start date and **On loan** from then on. Decline and cancel work the same way.
6. **Return.** As Owner: **Mark returned**. Borrower gets a receipt email.
7. **Admin view.** Promote one account (setup step 7) and open **Admin**: remove any listing,
   see all loans, toggle Trusted Lender (a badge appears on that lender's tools), and check
   **Automation failures**.
8. **Overdue reminder.** A loan is overdue only after its `endDate` has passed, and the request
   form can't create past dates, so you can't see this one right away. Options:
   - Request a one-day loan for today, approve it, and wait. The schedule runs daily at 08:00
     UTC, and the loan counts as overdue from the next UTC day.
   - Or, for a quicker demo, open the Convex dashboard (`npx convex dashboard`, local at
     http://127.0.0.1:6790), edit an approved `borrowRequests` row so that `endDate` is in the
     past, then run the workflow now:

     ```bash
     MSYS_NO_PATHCONV=1 docker compose exec -e N8N_RUNNERS_BROKER_PORT=5690 n8n n8n execute --id=LendLoopRemind01
     ```

     (PowerShell: drop the `MSYS_NO_PATHCONV=1` prefix.) The running n8n instance already uses
     the task-runner broker port 5679, so the CLI process needs a different one. Alternatively, open the workflow in the n8n UI and click
     **Execute workflow**.

   Borrower gets "Reminder: please return the …", and the loan's activity shows "Reminder sent".
   Run it again the same day: no second email, because Convex leaves out loans already reminded
   today.

   Note: n8n runs the error workflow for **schedule and webhook** executions only. A run started
   from the CLI or by hand in the UI that fails does **not** trigger the error workflow. It shows
   up as failed in n8n's execution list instead.
9. **See a failure.** Stop Mailpit (`docker compose stop mailpit`) and create a request. The
   send email node tries 3 times, 5 s apart, then the error workflow runs and records
   `workflow_failed`, which appears under **Admin → Automation failures**. Its alert email is
   delivered only if Mailpit is back within the alert's own retries; the Convex record is written
   either way. Run `docker compose start mailpit` afterwards. Stopping n8n instead
   (`docker compose stop n8n`) shows the Convex side: the outbox retries for about 13 minutes,
   then the failed delivery appears in the same admin list.

## Security and data minimization

- **RBAC in Convex, not the UI.** Every public query and mutation that reads or changes
  member data starts with a helper from `convex/lib/auth.ts`: `requireUser`, `requireAdmin`,
  `requireToolOwner` or `requireRequestParty`. The exceptions are deliberate:
  `tools.listPublic` is the unauthenticated landing-page query (see the projection below), and
  `users.store` / `users.me` work from the caller's own verified Clerk identity. The UI hides
  buttons too, but that is cosmetic. Roles live in the
  Convex `users` table. `users.store` takes no arguments, so a client can't set its own role or
  Trusted Lender flag. The first admin is promoted with an internal mutation run from the CLI.
- **Input validation.** Convex validators plus explicit checks: fixed category and condition
  lists, name 1–80 characters, description up to 500, strict `YYYY-MM-DD` dates, and loans of
  at most 30 days. The HTTP actions accept only known body keys: `idempotencyKey` (1–200
  characters), `type` (one of three values), `detail` (up to 500 characters) and `requestId`,
  which must parse as a real `borrowRequests` id (`normalizeId`), else 400.
- **Public page projection.** `tools.listPublic` builds `{ name, category }` explicitly for
  each available tool. It never spreads the document, so owner ids and descriptions can't leak.
  Admin and loan views show display names, never emails (the admin Users tab is the exception).
- **Minimal payloads to n8n.** Notification: `{ eventId, requestId, event, toolName,
  recipientEmail, recipientFirstName, startDate, endDate }`. Overdue loans: `{ requestId,
  borrowerEmail, borrowerFirstName, toolName, endDate }`. No owner/borrower ids, no other
  party's email, no descriptions. n8n also re-validates the incoming payload against an
  allow-list and drops the headers and raw body before the email step.
- **Signed in both directions.** `X-LendLoop-Signature = hex(HMAC-SHA256(secret, timestamp +
  "." + rawBody))` with `X-LendLoop-Timestamp` in Unix seconds (`convex/lib/signing.ts`). The
  receiver checks the signature over the raw bytes, rejects timestamps more than 5 minutes off
  (replay window), compares in constant time, and fails closed if the secret is missing. The
  same rules apply in Convex's HTTP actions and in n8n's "Verify signature" Code node. The
  GET to `/overdue-loans` signs an empty body. A failed check returns a generic 401. If the
  secret isn't configured, Convex answers 500 ("Server misconfigured") and n8n's verify step
  rejects the request, so nothing is accepted unsigned. Both senders emit lowercase hex, and
  Convex accepts only lowercase. n8n's node decodes the hex with `Buffer.from(sig, "hex")`, so
  it would also accept the uppercase spelling of a valid signature. That is harmless: the MAC
  bytes must still match.
- **Idempotent write-backs.** `automationEvents.idempotencyKey` is checked and inserted in
  one Convex transaction: `notify:{eventId}`, `reminder:{requestId}:{YYYY-MM-DD}`,
  `failure:{executionId}`. A retried POST returns 200 "duplicate" and creates no second row. n8n
  also dedupes incoming webhooks on `eventId`, so a redelivered outbox event sends no second
  email.
- **Secrets.** Clerk keys live in `.env.local`. The HMAC secret and Clerk issuer live in Convex
  env. The n8n encryption key, the HMAC secret and the alert address live in `.env` (compose →
  container env). The SMTP connection is an n8n credential, encrypted at rest. The exported
  workflow and credential JSON contain no secrets: `scripts/check-workflows.mjs` scans them in
  CI. The export script also strips instance metadata (owner name/email, project ids) from raw
  n8n exports.
- **Network exposure.** All compose ports are bound to 127.0.0.1, so Mailpit's inbox and the
  n8n editor are not reachable from your LAN. The Convex local backend, however, listens on
  `0.0.0.0:3210/3211`, so other machines on your network can reach it. They still can't do
  anything without a valid Clerk JWT, the HMAC secret or the deployment's admin key. Block
  those ports in your firewall if that matters on your network.
- **Soft deletes.** Removed tools keep their history (`removedAt`). Pending requests on them (and,
  for admin removals, approved loans that haven't started) are declined with a notification. An
  owner can't remove a tool while it has an approved loan.
- **Error text.** Outbox errors store HTTP status codes only (response bodies could echo
  personal data). The error workflow redacts email addresses from failure messages before
  storing them.

## Reliability and error handling

- **Transactional outbox.** The state change and the outbox row commit together, so there is
  never a notification without a state change, or the other way round. Delivery retries with
  backoff (10 s, 30 s, 2 min, 10 min: 5 attempts in total, 10 s timeout each, redirects count as
  failures), then the row is marked `failed`. A one-minute cron re-schedules deliveries
  stranded by an interrupted action.
- **n8n retries.** The email and HTTP nodes use Retry On Fail (3 tries, 5 s apart). The webhook
  answers 200 before sending the email, so a slow SMTP server doesn't time out the Convex call.
  Reminders go through a loop, one loan at a time: each email is recorded in Convex before the
  next loan is tried, so a failure halfway through a run can't leave sent-but-unrecorded
  reminders behind.
- **Error workflow.** "LendLoop - Error handler" is the error workflow of both main workflows.
  It emails an admin alert to Mailpit and POSTs a signed `workflow_failed` event (idempotency key
  `failure:{executionId}`) to Convex. If the alert email fails, it still records the event.
- **Admin visibility.** **Admin → Automation failures** lists failed outbox deliveries and
  failed workflow runs, newest first, without showing payloads.
- **Backend errors.** Every error a Convex function raises comes from one catalog
  (`convex/lib/errors.ts`). Each entry has a broad `code` (`UNAUTHENTICATED`, `FORBIDDEN`,
  `NOT_FOUND`, `INVALID`, `CONFLICT`), a specific `reason` (e.g. `NOT_REQUEST_PARTY`,
  `LOAN_OVERLAP`) and the user-facing message. `fail("LOAN_TOO_LONG", 30)` is type-checked, so
  an unknown reason or a missing argument doesn't compile. One parser, `parseAppError`, reads
  these errors in the UI, the HTTP endpoint and the tests. Anything else, such as a network
  failure or a bug, shows the user a generic message instead of internal details.

## Testing

```bash
npm run typecheck
npm run lint
npm test                          # Vitest: convex-test (edge runtime) + node tests
node scripts/check-workflows.mjs  # secret scan of n8n/workflows and n8n/credentials
```

The tests cover authorization (admin-only functions, owner-only and party-only actions,
attempts to act on other users' tools and requests, user sync never changing role or Trusted Lender), lending rules (date validation, overlaps, cancel/approve/decline/
return transitions, soft delete), signature verification (valid, tampered, stale, future,
malformed, missing secret), idempotent write-backs, outbox retries and recovery, the HTTP
endpoints end to end, and the secret scanner itself. Failure tests assert the specific error
`reason`, not just the broad code, so a test can't pass because the function failed for a
different rule. GitHub Actions runs the same four commands
on every push to `main` and on pull requests (`.github/workflows/ci.yml`).

The n8n workflows and the full flow (app → Convex → n8n → Mailpit → Convex) were checked by
hand against the running stack. There is no automated end-to-end test.

## What I would change for production

- **Hosted services.** Production instances of Clerk (own domain, production keys) and Convex
  (cloud deployment, `npx convex deploy`), the Next.js app on a host such as Vercel, and n8n on
  a managed or hardened host behind TLS with authentication. Configuration is already
  env-driven, so this is a deployment exercise rather than a rewrite.
- **n8n hardening.** Turn `N8N_BLOCK_ENV_ACCESS_IN_NODE` back on: put the HMAC secret in an n8n
  credential (or an external secrets store) instead of `$env`, so workflow editors can't read the
  container environment. Use secure cookies (TLS), queue mode with a Postgres database, pinned
  image upgrades, and `N8N_DIAGNOSTICS_ENABLED=false` if telemetry isn't wanted.
- **Execution data retention.** n8n keeps execution data, including the recipient email in the
  payload, for 14 days by default. In production I would set `EXECUTIONS_DATA_SAVE_ON_SUCCESS=none`
  and a shorter `EXECUTIONS_DATA_MAX_AGE` for stricter data minimization.
- **Outbox pruning.** Convex `outbox` rows keep their payload, including the recipient email,
  after they are sent. A daily cron would delete `sent` rows older than a few days (and
  `failed` rows once an admin has seen them).
- **Real email provider** (SES, Postmark, …) with SPF/DKIM, bounce handling, and an unsubscribe
  or notification-preference setting.
- **Secret rotation.** Rotate `LENDLOOP_WEBHOOK_SECRET` with a short overlap period (accept the
  old and new secret during the switch), and rotate the Clerk secret key and the n8n
  encryption key on a schedule or after any exposure.
- **Sturdier failure keys.** `failure:{executionId}` relies on n8n's execution counter. If the
  n8n database were wiped, ids would start over and a new failure could be taken for a duplicate
  of an old one. Use `failure:{workflowId}:{executionId}:{startedAt}` instead.
- **Response integrity.** Convex's `/overdue-loans` response isn't signed. It travels over
  loopback here, but in production it would go over TLS (and could be signed too).
- **Rate limiting** on mutations (e.g. requests per user per hour) and on the HTTP actions.
- **User sync via Clerk webhooks**, so email/name changes and account deletions reach Convex
  without waiting for the user's next visit (and personal data can be deleted on request).
- **Monitoring and alerting** (Sentry for the app, n8n failure alerts to Slack/PagerDuty),
  **backups** of Convex and the n8n database, and an **audit log** of admin actions.
- **Timezone-aware due dates.** Today all dates are UTC calendar days. Store a timezone per
  user or neighborhood and send reminders in local morning hours.
- **Translations.** Error messages are English and live in the backend catalog. To support
  more languages, the UI would translate on the stable `reason` key (with the catalog message
  as a fallback), so no backend change would be needed.
- **Scale.** Several queries scan all rows of a kind (e.g. per-tool loan checks, admin lists)
  and do N+1 lookups for names. That is fine for a neighborhood, but at scale they would need
  pagination and denormalized fields.

## Known limitations

- **Overdue reminders can't be demoed instantly** without editing data (see walkthrough step 8),
  because the request form doesn't accept past dates.
- **CLI and manual n8n runs don't trigger the error workflow.** Only schedule and webhook runs do
  (n8n behavior).
- **Retrying a failed n8n execution by hand more than 5 minutes later fails the signature check.**
  The callback's timestamp was signed during the original run. Let the next scheduled run pick
  the loan up, or re-trigger the event.
- **Webhook dedupe marks an `eventId` as seen before the email is sent.** If the send then fails
  for good, a redelivery of the same event won't retry the email. The failure is reported
  through the error workflow and the admin view instead, which I preferred over the risk of
  duplicate emails.
- **No seed data.** Create your own users and tools with the walkthrough.
- **The local Convex backend listens on all interfaces** (see network exposure).
- **Anonymous Convex agent mode** (`CONVEX_AGENT_MODE=anonymous`) is a beta feature of the
  Convex CLI. If it misbehaves, use plain `npx convex dev` with a free Convex account.
- **Dates are UTC calendar days** (see production changes).
- **Date-based badges can lag at midnight UTC.** "Available", "Approved"/"On loan", "Overdue"
  and "Expired" are computed inside Convex queries from today's date. Convex re-runs a query
  only when the data it read changes, so an open tab (or the cached public list) can show
  yesterday's state until the next write to those tables or a reload. Passing `today` from the
  client as an argument would fix it (the overdue-reminder endpoint already works that way).
- **An approved loan can't be cancelled before it starts.** As in the spec, only pending
  requests can be cancelled. If plans change, the owner's only option is **Mark returned**,
  which sends the borrower a "thanks for returning" receipt. A "withdraw approval" or
  "cancel loan" action would be the next lifecycle addition.
