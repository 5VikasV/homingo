# Optional server integration

The main landing page and browser workspace need no external accounts or keys. The server integration is retained for separately configured source-repair experiments and is not the default product flow.

It uses a Groq investigator, Vercel Workflow orchestration, an isolated Node application in Vercel Sandbox, and a trusted payment/catalog provider backed by Neon. The investigator can propose a constrained application policy; it cannot alter authoritative records or declare its own successful recovery.

## Configuration

1. Connect a free Vercel project using `npx vercel link` and `npx vercel env pull`. Production authentication uses the project-scoped mechanism; the access-token alternative documented in `.env.example` is also supported.
2. Add `GROQ_API_KEY`, `DATABASE_URL`, and `APP_URL` to the local environment and the Vercel project's server environment. `APP_URL` must be the public HTTPS origin used by the isolated application.
3. Leave `NIGHTSHIFT_LIVE_ENABLED=false` and `NIGHTSHIFT_LIVE_SMOKE_PASSED=false` while checking actual service access.
4. Run `npm run smoke:live`. After a genuine successful check, enable both flags and redeploy.
5. Complete an actual account-backed incident before describing the full cloud execution as validated. The infrastructure check alone is insufficient.

The database initializes its tables automatically; `database/schema.sql` documents them. Keys stay server-side and must not use a `NEXT_PUBLIC_` prefix. Do not commit `.env.local`, downloaded credentials, or provider connection URLs.

## Bounds

The existing configured defaults reserve one active run globally, eight starts daily, two candidate revisions, six model calls, 16,000 total inference tokens, and an eight-minute Sandbox deadline. Account limits can vary; examine actual provider allowances before relying on this integration publicly. Never enable a paid plan to bypass a failed check.

Cloud execution was not validated with real credentials during the account-free redesign. Local HTTP harness tests and successful website builds do not establish that cloud path's operation.
