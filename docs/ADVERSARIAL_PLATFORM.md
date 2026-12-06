# Adversarial repair verification

NIGHTSHIFT executes a controlled checkout application, checks its business state, and retains the inputs that contradict a proposed repair. The original fixed 32-condition baseline remains intact. Generated execution campaigns add a separate layer of seeded challenges and an event inspector.

## Implementation and scope

| Technique | NIGHTSHIFT implementation | Boundary |
| --- | --- | --- |
| Seeded fault exploration | A root seed produces bounded suites with explicit request arrivals, response delays/loss, retries, and payment events. Each branch retains its initial state, schedule, and policy fingerprint. | Branches start independently from a common scenario origin. They are not arbitrary runtime snapshots or coverage-guided exploration. |
| Execution inspection | A domain event timeline records actual evaluator transitions, requests, modeled responses, state snapshots, and violated invariants. The same suite executes under the original, initial, and stronger policies. | The inspector records the reference application's own events. It does not record arbitrary browser runtimes or inspect unrelated program variables. |
| Financial simulation | The reference kernel owns a logical clock and deterministic event queue. Financial and pricing checks inspect ledger, catalog, fulfillment, and event state rather than trusting HTTP success. | The application model does not execute distributed consensus, real bank transfers, disk corruption, or a production network. |

The landing illustration uses independently authored curved SVG paths. Product branches and timelines use executed results.

## Execution model

`src/lib/verification/discovery.ts` generates suites from a root seed and branch index. The retained suite includes its derived scheduler seed and complete execution configuration. Replaying the complete suite, matching policy source, and matching runtime reproduces the logical business outcomes. Wall-clock computation duration is measured and can vary.

The v3 kernel uses an event queue ordered by logical time with seeded tie breaking. It interleaves request arrivals, attempts, committed effects, delayed/lost acknowledgements, and payment webhooks. A lost response can follow a committed charge. Duplicate settlement delivery and an older authorization arriving after settlement exercise event deduplication and monotonic transaction versions. Pricing executes scheduled catalog/cache requests with customer, currency, product, and version boundaries.

The initial repair uses a delimiter-based identity and no settlement guards. The stronger discovery policy uses structured identity plus explicit event deduplication and version guards. Those extra policy fields participate in its source fingerprint. The existing ordinary policies and fixed baseline inputs retain their previous semantics and fingerprints.

The trace captures actual state after evaluator transitions. Safety checks mark the first event where a defined invariant becomes false. Availability and completion are checked at the bounded end of an execution. Successful HTTP responses can still fail ownership, amount, price, uniqueness, fulfillment, or transaction-state checks. Cache read/fill operations are atomic in this model; the visualization does not establish behavior of a threaded cache implementation.

```mermaid
flowchart LR
  Seed[Root seed] --> Suites[Generated suites and schedules]
  Suites --> Kernel[Versioned reference kernel]
  Policies[Fingerprinted policies] --> Kernel
  Kernel --> Verdict[Business invariants]
  Kernel --> Trace[Requests, responses and state timeline]
  Verdict --> Witness[Retained failure and reduction]
  Witness --> Export[Executable Node regression]
```

## Bounds and failure handling

- Browser discovery defaults to 48 branches and is capped at 64. A suite is capped at 64 requests; traces are capped at 512 events. Campaigns have a maximum five-second computation budget and support cancellation. Cancellation, budget exhaustion, or unfinished events remain explicit outcomes.
- Connected investigations add 24 initial and 24 stronger generated branches, each stage with a three-second exploration budget, beside the required 32 baseline conditions for each policy. No additional model, Olostep, n8n, or Sandbox requests are made for those branches.
- New connected records carry `explorationVersion: 1`. Completion checks regenerated suite/configuration identity and reexecutes the business outcomes. Incomplete generated campaigns or an actual stronger-policy violation prevent accepted recovery. Older records without this field keep their original baseline-only proof scope.
- Traces are generated on selection rather than persisted inside every campaign cell. Connected rows retain bounded summaries and complete input suites; writes and reads reject payloads above 1,500,000 characters. No over-limit row is deliberately saved.
- Reduction preserves initial state and the execution configuration while removing request units. Concurrent groups remain indivisible. Its finite evaluation allowance finds a bounded reproducer; it does not establish a globally minimal failure or exhaust all software executions.

## Historical proof and portable tests

`runtime-registry.ts` dispatches evaluation by the saved `runtimeVersion`. The v2 kernel is retained byte-for-byte as `public/replay-runtime-v2.mjs`; its SHA-256 is `d6c2af818f41b3119e95ddd671d32acc86cf920b4fe2255017b5f8215464abe6`. New work uses v3. A future semantic change must archive its previous kernel and preserve its generator/policy contract before changing the current asset.

Opening a completed connected investigation reexecutes its ordinary workload, retained witness, and all baseline cells with the matching runtime. If exploration exists, its exact generated inputs and results are checked as well. Response-only `proofValidation` reports `verified`, `invalid`, or `unsupported`, together with the recorded runtime and whether it is current. Reads do not rewrite the saved completed proof. An unavailable runtime remains an archived record without a fresh verification claim.

Regression export selects the recorded runtime asset, verifies policy fingerprints and the retained failure/recovery, then embeds the kernel and fixture into a standalone `.mjs` file. Run it with `node --test <downloaded-file>.mjs`. It executes the same logical application model without a website, cloud account, npm dependency, or provider credential. It does not automatically patch or test an unrelated repository's application code.

## Existing integrations

The n8n workflow keeps its authenticated six-stage callback contract: reproduce, research, challenge, reduce, verify, complete. Server-generated exploration runs inside existing challenge/verify stages. Data Tables continue to store durable progress and history; compare-and-swap leases prevent stale or duplicate callbacks from overwriting newer work.

Olostep remains an external research provider. Its official-source citations support investigation context; ledger/catalog execution determines correctness. Same-day research reuse, eight daily connected starts, and idempotent stage callbacks bound account use. The feature adds no continuous schedule or paid-account changes. Credentials remain server-side in ignored local environment files and Vercel settings.

The optional Groq/Vercel Workflow/Vercel Sandbox/Neon source-repair path is preserved separately. It validates a constrained policy module, executes an isolated service, and checks authoritative provider state through independent HTTP verification. It remains gated by its own configuration and live checks. The new execution inspector does not claim that the browser reference campaign ran in Sandbox. See [CONNECTED_INTEGRATION.md](CONNECTED_INTEGRATION.md) and [LIVE_INTEGRATION.md](LIVE_INTEGRATION.md).

## GitHub pull requests and Vercel previews

The repository includes `.github/workflows/checks.yml`, an offline pull-request check with read-only repository permission and no cloud credentials. It builds, typechecks, runs tests, and executes `npm run check:adversarial`. The latter verifies 192 generated branches across two systems, two fixed root seeds, and both repair policies. Its JSON artifact retains exact suites/configurations, source hashes, runtime version, observed outcomes, and the GitHub commit SHA. Artifacts expire after seven days. Local output goes to ignored `artifacts/adversarial/`.

The workflow becomes active only after it is pushed to a repository with Actions enabled. This change does not claim an account-side run, post pull-request comments, create an installed GitHub App, or modify branch protection. Repository owners can make the check required after observing a successful run. [GitHub documents the pull-request event and fork permission model](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows). It does not use privileged `pull_request_target` to execute contributor code with secrets. [GitHub's security guidance explains that distinction](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target).

Vercel's Git integration can create a preview deployment for each branch/PR and supply its URL. That remains an account/project setting, rather than a new NIGHTSHIFT claim of deployment verification. [Vercel documents preview URLs and GitHub behavior](https://vercel.com/docs/git/vercel-for-github).

To verify the deployed UI, use the existing browser suite with a known authorized preview URL:

```sh
PLAYWRIGHT_BASE_URL=https://your-preview.vercel.app npm run test:browser
```

Those interaction tests exercise the hosted workspace and its reference application. They are not financial requests against a merchant production service. Preview deployment protection may require an authenticated browser or an account-configured automation bypass; do not put a bypass secret in a public URL, report, bundle, or PR artifact. No protection setting is changed here. [Vercel documents deployment protection](https://vercel.com/docs/deployment-protection).

The deployed account-backed n8n/Olostep flow still requires a separately observed canary after the matching website version is deployed. Unit tests, offline CI, and local reference traces must not be presented as proof of a fresh account-backed production run.
