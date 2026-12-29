ScessaAI / ApostreopheAI — Phase 45 Integration Bundle
======================================================

This bundle completes the backend integration layer for the existing Phase 45
background-job, transactional-outbox, and webhook-delivery infrastructure.

IMPORTANT: The uploaded backend already had the Phase 45 database tables,
claim/complete RPCs, worker foundation, and webhook endpoint route. The route
already uses webhooks.manage_self and scopes all reads/writes to the current
user and ScessaAI product. This integration mounts that router in Express and
completes the local worker runtime; it does not create or replace database
objects.

WHAT IS INCLUDED
----------------
- src/routes/webhook-endpoints.js
  Authenticated, per-user webhook endpoint management. Uses
  webhooks.manage_self (not webhooks.manage) and verifies new endpoints through
  a public HTTPS challenge before activating them.
- src/workers/ecosystem-worker.js
  Existing claim/complete worker, with built-in handler loading and rejection
  of webhook query strings and fragments.
- src/workers/job-handlers.js
  One deliberately limited, non-mutating system.health_check handler.
- src/workers/job-queue.js
  Validated and idempotent insert helper for the existing
  ecosystem_background_jobs table. No table/schema changes.
- src/workers/phase45-smoke.js
  Safe one-shot smoke test for a health-check job and one outbox event.
- Test files for webhook route wiring, handler, queue validation, and worker.

INTEGRATION
-----------
1. Extract this ZIP into the backend directory, for example:
   C:\Users\USER\scessaai-web\backend
   Keep the phase45-update folder and integrate-phase45.ps1 together.
2. Open PowerShell in that backend directory and run:
   powershell -ExecutionPolicy Bypass -File .\integrate-phase45.ps1
3. The script backs up every existing file it changes under:
   .\backups\phase45-<timestamp>\
   It merges the webhook route into the existing server.js, preserves other
   routes and package scripts, and runs Node syntax checks.
4. Run:
   npm test
5. When the queues are idle, run:
   npm run worker:smoke

DATABASE AND DATA SAFETY
-----------------------
- No migrations are required for this integration.
- No tables, indexes, policies, or RPCs are created, dropped, or replaced.
- Existing queue records are not reset or deleted.
- The queue helper enqueues into the existing ecosystem_background_jobs table.
- The smoke command first checks that jobs, outbox events, and webhook
  deliveries have no queued/pending/processing work. It aborts rather than
  risk claiming existing work. Run it while the application is quiet because
  another producer could enqueue work after the preflight check.
- On success, the smoke command intentionally retains two non-sensitive audit
  records: one completed system health-check job and one dispatched outbox
  event. They can be identified by the phase45-smoke prefix.

WORKER CONFIGURATION
--------------------
The worker remains opt-in. To run outbox dispatch and configured webhook
deliveries continuously, set this in backend .env:

  ECOSYSTEM_WORKER_ENABLED=true

Then run:

  npm run worker

Background-job execution remains paused unless
ECOSYSTEM_JOB_HANDLERS_MODULE points to a module that registers the handlers
for the job types actually used by the application. The included
job-handlers.js contains only the non-mutating system.health_check handler;
the smoke script loads it only for its isolated phase45-smoke queue. It is
not enabled automatically in production, so unrelated job types cannot be
claimed and marked failed by an incomplete handler registry.

For a single smoke cycle, the script itself sets the opt-in, one-shot, and
health-check handler variables; do not permanently set
ECOSYSTEM_WORKER_ONESHOT in .env.

The worker requires SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and a backend
service key via SUPABASE_SERVICE_ROLE_KEY or SUPABASE_SECRET_KEY. Never expose
or commit these values.

WEBHOOK SECRET KEY
------------------
Webhook endpoint creation additionally requires a dedicated 32-byte key in
backend .env:

  ECOSYSTEM_WEBHOOK_ENCRYPTION_KEY_V1=<64 hexadecimal characters>

Generate it locally in PowerShell only when enabling webhook endpoints:

  node -p "require('node:crypto').randomBytes(32).toString('hex')"

Copy the generated value directly into the local .env. Do not paste or upload
it, and do not reuse PLUGIN_CONNECTION_ENCRYPTION_KEY. If the key is absent,
the worker leaves webhook delivery processing paused; jobs and outbox dispatch
can still run.

A real webhook endpoint must be a publicly reachable HTTPS URL that accepts
POST JSON and echoes the exact challenge value during verification. No live
receiver handshake is included in this bundle or claimed as tested.

VERIFICATION BOUNDARIES
-----------------------
The source tests verify the handler, job input validation, route event list,
permission wiring, URL validation, and encryption/signature helpers. The live
Supabase smoke test must be run from the user's backend with its local .env.
A real webhook delivery/handshake remains unverified until a suitable public
HTTPS receiver is configured.
