# Architecture

NIGHTSHIFT separates the investigator’s hypothesis from the verifier’s verdict. Its current product boundary is a controlled repair laboratory with synthetic transactions, not an unattended integration into arbitrary production infrastructure.

## Two explicit modes

```mermaid
flowchart LR
  Visitor[Visitor] --> UI[Next.js workspace]
  UI --> Guided[Guided application model]
  Guided --> LocalChecks[Deterministic invariant checks]
  UI --> API[Session and incident APIs]
  API --> Flow[Vercel Workflow]
  Flow --> Model[Groq investigator]
  Model --> Tools[Bounded observation and patch tools]
  Tools --> Sandbox[Vercel Sandbox application]
  Sandbox --> Provider[Trusted payment and catalog API]
  Flow --> Verifier[Independent workload verifier]
  Verifier --> Sandbox
  Provider --> DB[(Neon Postgres)]
  Verifier --> DB
  DB --> Report[Evidence and incident report]
  Report --> UI
```

**Guided lab** executes deterministic application logic in the browser. Its policies are predefined, and modeled delays are labeled. It is useful without credentials and has no inference cost. Its source comparison explains those policies; it is not a model-generated patch.

**Live repair** requires configured cloud accounts. It runs requests against isolated application code, obtains a source proposal from the runtime model, and records the actual checks and source identity. Credentials, execution availability, and quotas are evaluated before starting a live run.

## Experiment design

An incident compares the broken baseline, a labeled naive control, and a repair candidate against the same request seed, initial state, and fault schedule. Candidate verification uses additional cases. The fault remains enabled: disabling an injector cannot count as repairing checkout behavior.

Payment acknowledgement loss is injected after ledger commit. A request can therefore fail from the caller’s perspective even though a charge exists. Increasing timeout resolves some delayed responses but cannot resolve a gateway-reported failure after commit. Stable operation identity allows retrying without charging again.

Cache experiments include tenants sharing product identifiers and prices varying by currency. Cold-cache-only checks are insufficient; warm entries and reversed population order must also be tested.

## Trust boundaries

| Component             | Allowed                                                                               | Excluded                                                                       |
| --------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Visitor session       | Start and mutate its own run; inspect its report                                      | Mutating another visitor’s run                                                 |
| Investigator          | Read exposed evidence and designated source; propose a bounded patch; request testing | Assigning the recovery verdict or editing the verifier                         |
| Candidate application | Scoped catalog reads and payment operations for its experiment branch                 | Direct database credentials, ledger deletion, catalog edits, or fault controls |
| Verifier              | Execute workloads; compare outputs with authoritative records; record checks          | Accepting a model’s confidence statement as recovery                           |
| Workflow              | Reserve capacity, advance idempotent steps, persist evidence, expire resources        | Unbounded public inference or paid auto-upgrades                               |

Application source hashes identify the version that was tested and promoted. External credentials stay server-side. Session mutations and resumed workflow steps use idempotency to avoid repeating side effects. Quota reservations are global, not reset by a new anonymous browser session.

## Measurements and limits

- Guided p95 is a modeled application-time statistic; the UI labels the clock. Guided execution duration is measured separately.
- Live request latency is wall-clock data for the controlled environment, not a claim about a production customer’s network.
- Baseline duplicate charges remain incident impact. Patching code prevents new duplicates; rolling back code does not refund charges.
- A successful experiment establishes the checks and workload that passed. It does not prove universal correctness or calibrate an LLM confidence percentage.
- Active demo sessions provide the monitoring workload. Vercel Hobby is not being used to promise uninterrupted production monitoring.

## Deployment

Use a standard Next.js Vercel project with Node.js 26. Keep the project on Hobby and configure server-side environment variables. Sandbox authentication should use the project-scoped Vercel mechanism. Run the live smoke test before enabling live entry points.

Completed reports belong in the application database rather than relying on Workflow retention. Stop or expire sandboxes promptly. A missing provider or exhausted allowance produces an explicit unavailable state; guided execution remains available under its own label.
