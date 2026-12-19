# Accounts and execution budgets

The browser checkout and its reference simulations remain available without an account. New AI repairs, connected n8n/Olostep investigations, isolated Passport execution and the preserved legacy live-repair endpoints require a signed-in, invitation-approved account. A same-origin header or the previous anonymous browser capability cannot authorize those operations.

## Configure accounts

1. Create a Neon Postgres database and put its connection string in the server-only `DATABASE_URL` setting.
2. Set `BETTER_AUTH_URL` to the public origin and generate a high-entropy server-only `BETTER_AUTH_SECRET` of at least 32 characters. `APP_URL` supplies the origin when `BETTER_AUTH_URL` is empty. No OAuth app or third-party login setup is required.
3. Apply `database/access-schema.sql` to the application-owned database, or allow the configured application initializer to create missing tables when used. The tables are additive; existing n8n history and legacy provider records are preserved.
4. Register using a name, email and password of 12–128 characters. Better Auth hashes passwords and manages database-backed sessions. Registration creates an account; it does not automatically approve provider usage or establish verified ownership of the email address.
5. The owner issues a private, email-bound invitation after reviewing the intended account. No SMTP service is required and no automatic verification email is claimed.
6. Sign in and redeem the code with `POST /api/access/redeem` using `{code}`. The server takes the account from the authenticated session, checks the originating website and consumes the invitation in one transaction. A browser-supplied user ID is never accepted.

The owner-only issuance command is:

```sh
node --import tsx scripts/create-access-invite.ts --email reviewer@example.com
```

The command writes the code once to an owner-readable file under ignored `.local-data/invitations/`, and prints only its path. Share that code privately with the intended user; never publish it, commit it or include it in a video. The database stores SHA-256 code hashes and a keyed digest of the intended email, not a reusable plaintext code. Invitations expire after seven days by default and can be redeemed only once. Issuance requires the private database connection; there is no public invitation-generation endpoint or startup administrator password.

Better Auth owns password hashing, session validation, CSRF/origin protections and sign-out. Costly routes require both a valid session and active invitation approval, checked again inside the quota reservation transaction. Users can register freely but an unapproved account receives `INVITATION_REQUIRED` before any provider work. The browser receives its profile and allowances, never password hashes, server keys or the database connection. A working account-backed registration, sign-in, redemption and sign-out must be observed separately before claiming production validation.

## Atomic execution admission

Postgres serializes admissions on one application-owned budget row. It checks the account's active lease, the account's UTC-day allowance and every relevant global allowance in the same transaction before a provider is called. Reservations and charges survive separate Vercel invocations.

| Resource                | Per account / UTC day | Global / UTC day |
| ----------------------- | --------------------: | ---------------: |
| AI investigation        |                     3 |                8 |
| Connected investigation |                     2 |                8 |
| Isolated execution      |                     3 |                3 |

An AI investigation reserves **both AI and isolated-execution capacity** atomically because it launches a VM. Consequently, the shared isolated limit also bounds AI launches. Each account can have only one active expensive operation across resource types. AI and connected leases last ten minutes; standalone isolated leases last three minutes. The provider's own VM deadline is independently shorter.

The deployment owner may explicitly set server-only `NIGHTSHIFT_SANDBOX_DAILY_LIMIT` to an integer from `2` through `8` to choose the shared VM admission ceiling. Its default is `3`; missing, malformed, fractional or out-of-range values retain that default. AI repairs and standalone isolated runs draw from the same ceiling in their admission transaction. Changing this setting never clears prior charges, changes the three-VM-per-account daily limit or active-operation limit, increases the independent eight-AI-per-day ceiling, or changes the $2 total model validation budget. It does not enable rollout. The sample environment uses `3`. An explicit lower shared ceiling, or usage by other accounts, can prevent an account from using its full personal allowance.

Three daily AI starts allow payment and pricing investigations plus one retry. They reserve at most $0.54 of model allowance at six requests of $0.03 each per run; the configured per-run ceiling remains $0.20, or $0.60 across three runs. These are conservative application allowances rather than measured provider invoices. The $2 shared initial-validation model budget is cumulative and does not reset daily. Sandbox and n8n provider allowances also apply. A standalone isolated execution consumes one of the account's three shared VM admissions, reducing its available AI starts. Daily account counters use UTC and reset at 05:30 IST; increasing a cap preserves existing usage, including failed and cancelled attempts.

Idempotency is scoped to the authenticated account, resource, request key and UTC day. Repeated starts reuse the original reservation rather than spending again; a reused failed attempt is returned as failed rather than rerun automatically. Charged attempts remain charged after errors, cancellation and expiry. Completion releases the active lease, and late callbacks cannot reactivate it. AI model spending has an additional independent budget enforced by the AI adapter.

## Ownership and published proof

New connected records carry account ownership. Lists, reads and cancellation are restricted to that account. The previous anonymous cookie does not grant account access. Only the three explicitly curated, completed, ownerless legacy receipts remain publicly readable; they grant no execution or cancellation capability. The old live-repair report's existing read-only share capability remains separate from authenticated mutation access.

`GET /api/access` reports configuration booleans, `authMethod: "email-password"`, the signed-in user and `approved`. Usage is returned only for approved accounts. Missing account configuration fails closed. Provider status, a configured credential or an isolated unit test is not evidence that account sign-in, Neon or a real provider run succeeded.

After explicitly publishing a verified synthetic-source investigation, the owner may set optional server-only `NIGHTSHIFT_PUBLIC_PROOF_URL` to its same-origin `/share/ai/<token>` URL. The status endpoint resolves the unexpired read-only share and checks the retained model, Sandbox, source and corpus evidence before offering an “Inspect a verified repair” link in the workspace. Missing, invalid, expired, revoked or inconsistent proof omits the link without changing readiness. The link permits inspection and download, not new execution, and requires no account or credits. The sample setting is blank; this feature never publishes a run or enables rollout automatically.
