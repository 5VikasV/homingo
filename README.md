# NIGHTSHIFT

**Software breaks. Make the fix prove itself.**

NIGHTSHIFT is a browser-based repair verification workspace for Homingo Hack Days, problem B3 in the Automation track. Reproduce an incorrect customer outcome, compare repair strategies, then challenge the apparent fix with requests ordinary checks did not cover.

The defining interaction is a failure hidden inside a plausible repair: the stress map discovers it, a reducer isolates a short reproducer, and an exported regression test keeps that failure in the next repair's acceptance checks.

## The experience

- **A clear entrance:** an animated landing page explains the failure-to-recovery flow and opens an incident directly.
- **Two consequential incidents:** payment retries can charge an order more than once; a shared pricing cache can return another customer's price.
- **A repair that earns its result:** ordinary requests are followed by a campaign of 32 generated workloads across four condition families.
- **An inspectable stress map:** each cell comes from an executed workload, with its conditions and violated business checks available for inspection.
- **A small failure witness:** reduction removes unnecessary requests while retaining the same failed invariant, initial state, and fault schedule.
- **A regression check to keep:** download a standalone Node test containing the execution kernel, workload, rejected policy, and strengthened policy.

The reference checkout runs in the browser. Repair strategies are explicit executable policies; this account-free path does not call a runtime language model or connect to production customer systems. Timing introduced by the controlled gateway is modeled application time, while computation duration is measured. A passing campaign establishes the tested conditions rather than universal correctness.

## Run locally

Use Node.js 26 and npm. No container tooling, account, API key, or database is needed for the main experience.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The landing page is at `/`; the product is at `/workspace`.

To open a fresh payment incident directly:

```text
http://localhost:3000/workspace?scenario=payments&start=incident
```

Use `scenario=cache` for the pricing incident.

## How the challenge works

An ordinary repair stabilizes an identity key by joining its fields with a delimiter. Normal requests can pass while different customer identities still produce an identical key. The challenger varies identifiers, retry patterns, concurrency, currencies, and cache state rather than merely changing prices under a new seed.

The verifier compares actual ledger and catalog outcomes against authoritative records. It cannot declare success because a policy is named "strengthened." The reducer preserves the selected invariant and treats concurrent request groups as indivisible units. Its result is the smallest reproducer found within the bounded search, not a claim of global mathematical minimality.

The resulting regression file runs independently:

```bash
node --test nightshift-regression-payments.mjs
```

The file checks that the rejected intervention fails the retained invariant and that the strengthened repair passes it. Historical duplicate charges remain incident impact; testing a forward repair does not refund them.

## Validate

```bash
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:browser
```

The normal browser suite covers the landing-to-workspace flow, both scenarios, the stress map and witness, report downloads, persistence, and narrow viewports. A separate recording run is described in the [showcase script](docs/SHOWCASE_SCRIPT.md). Completed checks and execution limits are recorded in [VALIDATION.md](docs/VALIDATION.md).

## Deploy to Vercel

Import the public repository into a standard Next.js Vercel project. Use root directory `./`, the default build command (`npm run build`), automatic dependency installation, and the Next.js output default. Leave environment variables empty for the account-free experience.

The optional server integration remains separately gated. It is not required for the main workspace and must not be described as validated without its own account-backed checks. See [LIVE_INTEGRATION.md](docs/LIVE_INTEGRATION.md).

## Architecture and research

The core is a dependency-free execution kernel shared by browser verification and downloaded Node tests. Seeded workload generation, reduction, campaign progress, cancellation, and artifact creation sit above it. The application shell uses Next.js, React, TypeScript, and scoped styling; animated signals use React Bits Threads and Motion.

See [architecture](docs/ARCHITECTURE.md), [primary-source research](docs/RESEARCH.md), and the [submission checklist](docs/SUBMISSION.md).

## AI tools and library disclosure

The competition permits AI development tools and requires disclosure in the repository. This section is technical submission provenance rather than website copy.

- **Development assistant:** OpenAI Codex, used for research, implementation, tests, and documentation with delegated engineering tasks.
- **Main runtime:** deterministic browser execution with declared repair strategies; no runtime language model is required.
- **Optional runtime integration:** Groq-hosted `openai/gpt-oss-120b`, Vercel Sandbox, Vercel Workflow, and Neon Postgres. This is disabled until configured and checked.
- **Application and interaction:** Next.js, React, TypeScript, Tailwind CSS, Lucide React, Motion, and React Bits Threads. Existing server/source inspection dependencies remain pinned in the lockfile.
- **Typography:** bundled Manrope, subject to its SIL Open Font License.
- **Verification and recording:** Vitest, Playwright, and FFmpeg.

Preserve the upstream notices for adapted components and bundled fonts. Original project code is [MIT licensed](LICENSE); third-party assets retain their own license conditions.

## Submission

Homingo requires a public GitHub repository with setup instructions and a short working video. A hosted website and deck are optional additions. The published cutoff is **6 December 2026, 11:59 PM IST**. [Official procedure](https://hackathon.homingo.co.in/how-it-works)
