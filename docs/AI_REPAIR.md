# Live AI repair

The AI Repair workspace accepts a single-file JavaScript handler instead of selecting a predefined repair policy. OpenAI proposes structured inspection, experiment and patch actions; n8n routes the actions, while a trusted runner and independent business oracle determine outcomes.

## Connect the accounts

Set server-only values in the ignored owner-readable `.env.local` and the matching Vercel environment:

- `DATABASE_URL`: a Neon PostgreSQL connection; stores account sessions, private runs and transactional quotas.
- `BETTER_AUTH_SECRET`: a random secret of at least 32 characters.
- `BETTER_AUTH_URL`: the public HTTPS website origin, matching `APP_URL`.
- `OPENAI_API_KEY`: server-side Responses API access to `gpt-5.4-mini-2026-03-17`.
- Existing Vercel Sandbox and n8n credentials. GitHub repository access is not required for first-party email/password accounts.
- `N8N_AI_CALLBACK_CREDENTIAL_ID`, `N8N_AI_WORKFLOW_ID`, `N8N_AI_ERROR_WORKFLOW_ID`, `N8N_AI_WEBHOOK_URL`: provisioned below.
- `NIGHTSHIFT_AI_REPAIR_ENABLED=false` until a real authenticated model/Sandbox investigation passes.

Create a free Neon project, open Connect, and copy its PostgreSQL connection string into `DATABASE_URL`. Never paste credentials into chat, source, exported workflows, test evidence or public receipts. Account registration and invitation admission are documented in ACCOUNT_ACCESS.md.

```sh
node --import tsx scripts/setup-ai-repair.ts --check
node --import tsx scripts/setup-ai-repair.ts --provision
# Deploy the matching callback endpoints, then publish the workflow.
node --import tsx scripts/setup-ai-repair.ts --activate
```

Provisioning creates application-owned inactive resources and a dedicated header credential using the current `N8N_WEBHOOK_SECRET`. It does not reuse or change the legacy callback credential or investigation workflow. The script checks every workflow-list page and stops on an existing AI workflow name without a matching application-owned local identifier, preventing duplicate imports. Keep the provisioned identifiers only in the ignored local environment. The error workflow marks an interrupted run failed and releases its active allowance. No external notifications are sent. Do not claim a successful account integration from configuration booleans or isolated unit tests.

## Target and execution contract

A target exports `async function handle(event, state, api)` in a single JavaScript module, up to 24 KiB. Imports are unavailable. The runner gives it only the selected contract's documented capabilities. Each fixture runs in a fresh hardened compartment inside a bounded worker in Vercel Sandbox; candidate source has no process, filesystem or network capability. The trusted host records controlled service operations, and the business oracle evaluates those records outside the candidate's control.

Six starter contracts cover payment idempotency, customer-price isolation, webhook ordering/deduplication, inventory reservations, refund bounds and accounting reconciliation. The custom JSON contract accepts user-defined expected outputs and explicit relationships. Its certification covers those declared examples and relationships; it does not infer unspecified production business rules.

The agent sees diagnostic inputs and observations. After a diagnostic-passing candidate, source bytes are frozen and fresh server-only final fixtures are committed by hash before execution. Final fixtures are not supplied to the model. A rejected candidate can receive bounded failed-check feedback; a revision needs a new final corpus. The agent never chooses the verifier or declares its own passing result. No predefined repair is substituted when model calls fail.

## Costs, ownership and failure handling

Admission is account-bound and transactionally reserves personal and global capacity before external work. One investigation reuses one isolated VM across baseline, experiments, diagnostics and certification; each fixture starts from fresh compartment state. The model allowance is six attempts, up to three candidates, a conservative US$0.20/run and US$2 total for initial validation. Every attempt reserves US$0.03 before the request and retains the reservation on failure, timeout or ambiguous completion; no automatic top-ups occur. Real token counts and provider response identifiers are retained separately from these conservative reservations.

Callbacks carry operation revisions. Repeated completed actions return the retained result; stale or concurrent actions cannot silently spend again. Expired in-flight work fails closed. Cancellation prevents late results from promoting a patch. Credentials stay on the server and are not written into the candidate VM.

## Evidence and validation

A verified result needs a completed model response, actual Vercel Sandbox execution, matching source/installed-source digests, a frozen final corpus and passing independent business checks. Local-process execution is explicitly labeled and cannot establish a cloud certificate.

The Passport contains source, retained fixtures, differences, event/receipt metadata, bundled restricted runtime and executable Node regressions. Its test runner checks file checksums and pinned source/fixture hashes before replay. Checksums are integrity checks, not a signed provider attestation.

The deployed payment and custom-code paths passed actual account-backed cloud checks; their retained outcomes and downloadable regression validation are recorded in [AI_REPAIR_VALIDATION.md](AI_REPAIR_VALIDATION.md). Run the source executor, agent, workflow, account and browser checks before a new rollout, followed by that environment's own real cloud canary. If database, account, n8n or Sandbox access is unavailable, keep public rollout disabled and state the specific blocker.
