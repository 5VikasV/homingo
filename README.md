# NIGHTSHIFT

**An AI on-call engineer that has to prove the fix.**

NIGHTSHIFT is an incident-response laboratory for the Homingo Hack Days B3 Automation problem. Break a small checkout system, inspect the evidence, compare repairs against the same workload, and challenge the result with a fresh test seed.

The default deployment is the account-free **guided lab**. Live AI execution is an explicit, separately configured mode and requires its own successful infrastructure smoke test.

The central question is practical: **did the application recover, or did its dashboard merely turn green?**

## What you can try

- **Payment retries:** a gateway loses an acknowledgement after committing a charge. Retrying with a new key can charge the customer twice. Increasing a timeout is an experimental control, not a sufficient repair.
- **Tenant cache:** a product-only cache key leaks one tenant’s price into another tenant’s response. Correctness tests include warm caches, currencies, and reversed population order.
- **Independent verification:** compare baseline, naive control, and candidate outcomes; inspect individual transactions and failed checks; challenge the repair with another seed.
- **Incident artifacts:** inspect source changes, evidence, measured results, and export the incident report.

## Running modes

| Mode           | What executes                                                                                                                                        | What it establishes                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Guided lab     | A deterministic, executable application model in the browser, using predefined repair policies. No model calls. Injected delays use a modeled clock. | Reproducible failure mechanics, business invariants, and experiment comparison. |
| Live AI repair | When configured, a server-side agent uses Groq, Vercel Sandbox, Workflow, and Neon to investigate and test a source change.                          | The outcome of the actual requests and checks recorded for that run.            |

The UI identifies its mode. Guided execution must not be described as a live LLM investigation. A passing workload is evidence about the cases tested, not a guarantee for arbitrary production systems. All payments and tenants are synthetic.

## Run locally

Prerequisites: Node.js 26 and npm. Docker is not used.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The guided lab does not require accounts or API keys.

For live execution, free Groq, Neon, and Vercel accounts are required:

1. Connect the deployed project using `npx vercel link` and `npx vercel env pull`. This creates `.env.local` with a local `VERCEL_OIDC_TOKEN`; deployed execution uses Vercel project authentication. The documented access-token alternative is supported too.
2. Add the entries from `.env.example` to `.env.local`, preserving its authentication values. Set `GROQ_API_KEY`, `DATABASE_URL`, and `APP_URL` to the public HTTPS deployment origin. Configure the corresponding server variables in Vercel too.
3. Keep both live-mode flags false while checking the actual accounts. Run the infrastructure smoke test below.
4. After it passes, set `NIGHTSHIFT_LIVE_SMOKE_PASSED=true` and `NIGHTSHIFT_LIVE_ENABLED=true` in the Vercel environment, then redeploy.
5. Complete an actual live incident before describing end-to-end live repair as validated. The infrastructure smoke alone does not establish that result.

The live database initializes its tables automatically; `database/schema.sql` documents them. Keep credentials out of the public repository and browser bundles. Do not enable paid plans or free trials to bypass a failed check.

```bash
npm run smoke:live
```

Treat the live smoke test as a prerequisite to advertising live repair. Missing credentials or quota exhaustion must remain visible rather than silently switching modes.

## Validation

```bash
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:browser
```

Scenario tests exercise multiple seeds and verify behavior rather than trusting a policy’s name. Browser tests cover the guided incident flow and a mobile viewport. Live provider execution is a separate check requiring configured accounts; an offline test pass does not imply that live cloud execution passed.

See the [validation record](docs/VALIDATION.md) for the checks actually completed and their limits.

## Architecture

The website uses Next.js and TypeScript. Guided experiments run locally. Live orchestration uses Vercel Workflow, source execution uses Vercel Sandbox, and durable incident evidence uses Neon Postgres. An investigator can propose application changes, but the authoritative payment ledger, catalog, and success verdict stay outside its editable environment.

See [architecture and trust boundaries](docs/ARCHITECTURE.md), [research and related work](docs/RESEARCH.md), and the [demo script](docs/DEMO_SCRIPT.md).

## Free-tier policy

The intended deployment is Vercel Hobby with free Groq and Neon accounts. The application reserves live capacity before starting work and bounds inference and sandbox lifetime. Do not enable a paid plan to bypass a failed smoke test. Current provider allowances can change; check the linked official pricing and the actual account’s limits before a public demonstration.

The configured default live budget is one active run, eight runs daily, two candidate revisions, six model calls, 16,000 total inference tokens per run, and an eight-minute sandbox deadline. Recorded or guided demonstrations remain labeled separately from live runs.

## Research basis

AI diagnosis, multi-agent investigation, and automated remediation are established capabilities. NIGHTSHIFT focuses on an inspectable experiment: a judge can inject a failure and test whether a proposed intervention restores customer-level correctness. [Cleric’s verification engineering](https://cleric.ai/blog/verifying-fixes) and [Microsoft AIOpsLab](https://github.com/microsoft/AIOpsLab) inform this approach. The project does not claim to be the first autonomous SRE system.

## AI tools, models, and libraries

- **Development assistant:** OpenAI Codex, used for research, implementation, tests, and documentation with delegated coding tasks.
- **Runtime model:** Groq-hosted `openai/gpt-oss-120b` in configured live mode. Guided mode uses no runtime model.
- **Application:** Next.js, React, TypeScript, Tailwind CSS, Lucide React, Motion, React Flow, and Recharts.
- **Live infrastructure:** Vercel Sandbox SDK, Vercel Workflow SDK, Neon serverless driver, and Zod.
- **Validation:** Vitest and Playwright. Demo video conversion uses FFmpeg when available.
- **Research:** public vendor documentation, engineering posts, benchmark repositories, and Homingo’s official rules; citations are collected in [RESEARCH.md](docs/RESEARCH.md).

No production telemetry, real card details, customer data, Docker images, or paid services are needed for the guided demonstration. Dependency versions are pinned by `package-lock.json`.

## Submission

Homingo requires a public GitHub repository with setup instructions and a short working demo video. The deployed website and deck are optional additions. The published deadline is **6 December 2026, 11:59 PM IST**. See the [submission checklist](docs/SUBMISSION.md) and [official procedure](https://hackathon.homingo.co.in/how-it-works).

## License

[MIT](LICENSE).
