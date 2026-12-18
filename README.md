# NIGHTSHIFT

**Live website:** [homingo-olive.vercel.app](https://homingo-olive.vercel.app/)

**Software breaks. Make the fix prove itself.**

NIGHTSHIFT is a repair verification workspace for Homingo Hack Days, problem B3 in the Automation track. Reproduce an incorrect customer outcome, compare repair strategies, then challenge the apparent fix with requests ordinary checks did not cover.

The defining interaction is a failure hidden inside a plausible repair: the stress map discovers it, a reducer isolates a short reproducer, and an exported regression test keeps that failure in the next repair's acceptance checks.

## AI Repair workspace

Submit a single-file JavaScript handler. NIGHTSHIFT investigates executed evidence, requests diagnostic experiments, generates replacement source and verifies it against a fresh server-side corpus. Six business contracts and custom JSON examples support different target programs. Source runs in a restricted Vercel Sandbox; independent business checks determine the outcome.

Two account-backed cloud investigations passed on 18 December 2026 through actual n8n, OpenAI and Vercel Sandbox connections:

- [Payment repair and its retained counterexamples](https://homingo-olive.vercel.app/share/ai/mId6TEYKx80XxKrwsSHrtFHe_6D5oicZ4XcaJK8rRcw): the first repair passed the original workload but failed 16 of 64 final business checks. A requested diagnostic experiment informed a stronger generated repair, which passed all 64 checks on a fresh corpus.
- [Custom weighted-cart handler](https://homingo-olive.vercel.app/share/ai/OdUSauqRwCNFapTN7EhLp-w3mX94VcPJ-ssPJttkvVg): generated source passed all 16 final checks for the supplied examples and their declared order relationship.

Each read-only receipt includes source, execution records, model and Sandbox evidence, hashes, and a downloadable Repair Passport. Both downloaded bundles passed standalone Node regression replay. Published links expire seven days after publication. These proofs concern controlled services and declared conditions; they do not certify arbitrary merchant production behavior.

Provider-backed work uses first-party email/password accounts with private invitation approval. Setup needs `DATABASE_URL`, `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` (or `APP_URL`). New accounts cannot spend provider quotas until an owner-issued, email-bound invitation is redeemed. The account-free reference workspaces remain available.

The deployed AI path is enabled after its cloud validation. Fresh installations default to disabled until their own checks pass. See [AI repair setup and limits](docs/AI_REPAIR.md), [account access](docs/ACCOUNT_ACCESS.md), and [observed release validation](docs/AI_REPAIR_VALIDATION.md).

## Project walkthrough video

[**Watch the full NIGHTSHIFT walkthrough**](https://homingo-olive.vercel.app/showcase.mp4)

A three-minute walkthrough of the project. The video is also included in this repository at [public/showcase.mp4](public/showcase.mp4).

## The experience

- **A clear entrance:** an animated landing page explains the failure-to-recovery flow and opens an incident directly.
- **Two consequential incidents:** payment retries can charge an order more than once; a shared pricing cache can return another customer's price.
- **A repair that earns its result:** ordinary requests are followed by a campaign of 32 generated workloads across four condition families.
- **An inspectable stress map:** each cell comes from an executed workload, with its conditions and violated business checks available for inspection.
- **Generated execution branches:** explore up to 64 seeded schedules with concurrent arrivals, delayed and lost replies, retries, duplicate webhooks, and out-of-order events, alongside the original 32 baseline conditions.
- **A state-level debugger:** select a branch, inspect its requests, responses and financial records, jump to the first violated invariant, compare three policies, and replay its exact execution configuration.
- **A small failure witness:** reduction removes unnecessary requests while retaining the same failed invariant, initial state, and fault schedule.
- **A regression check to keep:** download a standalone Node test containing the execution kernel, workload, rejected policy, and strengthened policy.
- **A connected investigation:** when configured, n8n coordinates server execution and persistent incident history while Olostep supplies a cited investigation from external sources. The same independent kernel checks the reference checkout's repair.

The account-free reference checkout runs in the browser. Its repair strategies are explicit executable policies; actual model-driven source repair is a separate authenticated workspace. Neither path connects to merchant production customer systems. The connected path moves reference verification to the server and adds account-backed orchestration, AI research, and history. External research is an attributed hypothesis; the reference ledger and catalog determine the repair's verdict. Timing introduced by the controlled gateway is modeled application time, while computation duration is measured. A passing campaign establishes the tested conditions rather than universal correctness.

## NIGHTSHIFT PARADOX

Open `/workspace?view=paradox` for controlled counterfactual experiments, repair selection and independent withheld checks. PARADOX varies execution conditions while retaining the same business inputs, records a breaking point, and isolates a failure without resetting its initial inventory. It automatically transforms inputs to check declared relationships such as request-order invariance and payment retry idempotency.

An executed five-service commerce model traces payment, order, inventory, accounting and refund effects. Its independent checker identifies contradictory read/write histories, overselling, repeated fulfillment and inconsistent financial records. All service records are simulated and explicitly labeled; they are not merchant production transactions.

The Repair Passport contains reproducible inputs, traces, policy differences, counterexamples, checksums and runnable Node.js regression tests. Optional Vercel Sandbox verification executes the trusted bundle without network access and retains its actual exit/test evidence. It uses separate, durable n8n quotas rather than enabling the older source-repair path. See [PARADOX research and boundaries](docs/PARADOX_RESEARCH.md) and [implementation priorities](docs/PARADOX_PLAN.md).

## Run locally

Use Node.js 26 and npm. The browser reference workspaces need no account or external credentials. AI repair and other provider-backed actions require the account and invitation setup described above.

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. The landing page is at `/`; the product is at `/workspace`. Its Checkout workspace, Execution lab, PARADOX, and Connected investigation modes preserve their separate sessions. Open `/workspace?view=simulation` to go directly to generated exploration.

To open a fresh payment incident directly:

```text
http://localhost:3000/workspace?scenario=payments&start=incident
```

Use `scenario=cache` for the pricing incident.

To configure the n8n and Olostep investigation, follow [CONNECTED_INTEGRATION.md](docs/CONNECTED_INTEGRATION.md) and [account access](docs/ACCOUNT_ACCESS.md). It needs partner credentials and Postgres-backed accounts; Groq and Vercel Sandbox are not required for that reference investigation. Keep actual credentials in the ignored `.env.local` file or server-side Vercel environment settings.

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
npm run check:adversarial
npm run build
npx playwright install chromium
npm run test:browser
```

The normal browser suite covers the landing-to-workspace flow, both scenarios, the stress map and witness, report downloads, persistence, and narrow viewports. A separate recording run is described in the [showcase script](docs/SHOWCASE_SCRIPT.md). Completed checks and execution limits are recorded in [VALIDATION.md](docs/VALIDATION.md).

On 5 December 2026, a privately authenticated investigation completed through the deployed n8n Cloud workflow and actual Olostep account: three official sources, a two-request retained failure, and all 32 strengthened conditions passing. The enabled public flow then passed its account-backed browser check. The validation notes keep these account checks separate from isolated interface tests.

## Deploy to Vercel

Import the public repository into a standard Next.js Vercel project. Use root directory `./`, the default build command (`npm run build`), automatic dependency installation, and the Next.js output default. Leave environment variables empty for the account-free experience.

For connected investigations, configure the server environment and publish the matching n8n workflow using [CONNECTED_INTEGRATION.md](docs/CONNECTED_INTEGRATION.md). Enable that path only after its actual account-backed checks succeed. The older source-repair integration using Groq, Neon, and Vercel Sandbox remains separately gated; see [LIVE_INTEGRATION.md](docs/LIVE_INTEGRATION.md).

## Architecture and research

The core is a dependency-free execution kernel shared by browser verification and downloaded Node tests. Seeded workload generation, a bounded event scheduler, state tracing, reduction, campaign progress, cancellation, and artifact creation sit above it. Historical receipts retain their compatible kernel. The application shell uses Next.js, React, TypeScript, and scoped styling; the landing animation uses original native SVG execution paths, while explanation transitions use Motion.

See the [adversarial platform design and research](docs/ADVERSARIAL_PLATFORM.md), [architecture](docs/ARCHITECTURE.md), [earlier primary-source research](docs/RESEARCH.md), and the [submission checklist](docs/SUBMISSION.md).

## AI tools and library disclosure

The competition permits AI development tools and requires disclosure in the repository. This section is technical submission provenance rather than website copy.

- **Development assistant:** OpenAI Codex, used for research, implementation, tests, and documentation with delegated engineering tasks.
- **UI/UX redesign and video production:** Devin, used for the interface redesign and project walkthrough video production.
- **Narration:** OpenAI `gpt-4o-mini-tts`, used to generate the walkthrough narration voice.
- **Caption timing:** Whisper, used to align captions with the walkthrough narration.
- **Reference verification:** deterministic execution of declared repair strategies in the browser or server; the verifier's verdict does not depend on a language model's confidence.
- **Connected investigation:** n8n Cloud workflow execution and Data Tables, plus the Olostep Answers API for structured investigation with source links. Olostep's hosted model supplies research; the canonical reference kernel supplies the repair verdict.
- **AI source repair:** server-side OpenAI Responses API, Better Auth email/password sessions, Postgres admission ledgers, and an SES/Acorn restricted source runner. Vercel Sandbox and the adaptive n8n controller remain gated until their combined live investigation passes.
- **Optional runtime integration:** Groq-hosted `openai/gpt-oss-120b`, Vercel Sandbox, Vercel Workflow, and Neon Postgres. This is disabled until configured and checked.
- **Application and interaction:** Next.js, React, TypeScript, Tailwind CSS, Lucide React, Motion, and React Bits Threads. Existing server/source inspection dependencies remain pinned in the lockfile.
- **Typography:** bundled Manrope, subject to its SIL Open Font License.
- **Verification and recording:** Vitest, Playwright, and FFmpeg.

Preserve the upstream notices for adapted components and bundled fonts. Original project code is [MIT licensed](LICENSE); third-party assets retain their own license conditions.
