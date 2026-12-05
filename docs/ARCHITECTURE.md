# Architecture

NIGHTSHIFT separates an intervention from its verdict. The account-free experience is a reference checkout running in the browser. A connected investigation adds n8n orchestration, server verification, persistent n8n Data Tables, and Olostep research. The verifier checks resulting orders, charges, and prices against authoritative state rather than trusting the repair's name, an AI explanation, or a status code.

```mermaid
flowchart LR
  Landing[Landing and incident explanation] --> Workspace[Incident workspace]
  Workspace --> Session[Session controller]
  Session --> Policy[Declared repair policy]
  Session --> Generator[Seeded workload generator]
  Generator --> Suite[Requests + initial state + fault schedule]
  Policy --> Kernel[Shared execution kernel]
  Suite --> Kernel
  Kernel --> Oracle[Business invariant checks]
  Oracle --> Map[32-cell stress map]
  Map --> Reducer[Bounded failure reduction]
  Reducer --> Witness[Retained failing requests]
  Witness --> Regression[Standalone Node regression test]
  Kernel --> Regression
```

## Routes and presentation

- `/` is the presentation-led entrance, with the product explanation and a small client-side animated signal background.
- `/workspace` holds the interactive incident session. Query parameters select a scenario and can create a fresh incident directly.
- Checkout workspace and Connected investigation are separate modes. Only one workflow is visible at a time, preventing a completed server run from appearing beside an unrelated browser incident's failure state. Switching modes preserves each session.
- Landing and workspace styles are scoped separately. Shared typography and color tokens form the visual identity without globally scaling every element.
- Raw records and source details belong in inspection views. The current outcome and next action remain central.

The background is decorative: content and controls remain complete under reduced motion, without WebGL, or before the effect loads.

## Execution model

`PolicySpec` declares the identity fields, key encoding, retry bounds, and cache behavior. It does not contain arbitrary executable user input.

`WorkloadSuite` separates the removable request list from authoritative records, starting cache entries, and the fault schedule. Each evaluation gets fresh execution state. Comparing policies therefore changes the intervention while retaining the experiment's conditions.

The canonical JavaScript kernel is shared by browser execution and exported tests. The TypeScript layer adds metadata, fingerprints, workload generation, campaign coordination, and export formatting. Keeping one kernel prevents the downloaded reproducer from quietly checking a different implementation.

## Incidents and difficult repairs

**Payments:** the gateway can lose an acknowledgement after a charge commits. A new identity on retry creates another charge. A delimiter-joined stable identity avoids that simple problem but can collide for different field tuples. Canonical tuple encoding keeps those operations distinct.

**Pricing:** cached values depend on customer, currency, product, and price version. Missing identity fields can return the wrong price. Even including every field can be ambiguous if the chosen encoding allows cross-field collisions. The verifier compares returned values with the scoped authoritative catalog.

The declared provider contract is part of this reference system; it is not a claim about the replay semantics of every external payment service.

Valid alternative interventions are accepted. Disabling caching is a legitimate mitigation if the checked outcomes remain correct; rotating a namespace alone does not repair a product-only identity. A correct full key is not rejected merely because it uses a particular namespace.

## Campaign and reduction

Each campaign contains four condition families and eight generated variations, for 32 evaluated workloads per policy. The conditions change relevant behavior, not just labels or amounts.

Campaign work is bounded, cancellable, and yields progress from completed evaluations. A time-limited or cancelled campaign remains incomplete. Starting another incident must discard late results from an older operation.

Reduction retains the selected failed invariant. It cannot silently remove the initial state or disable the fault. Concurrent request groups remain indivisible. The reducer reports the smallest reproducer found within its evaluation allowance; that statement does not claim a global minimum.

The witness records its requests, conditions, source/runtime identity, before-and-after outcomes, and reduction budget. A strengthened repair must pass both that witness and its completed campaign before the workspace declares verified recovery.

## Persistence and exports

Browser history retains a bounded set of incidents and compact campaign summaries. Witnesses contain the necessary reproduction state; full campaign event streams are not retained indefinitely. Older session formats are handled without inferring stress-test results they never produced.

The standalone `.mjs` artifact contains the same execution kernel plus serialized workload/policies and built-in Node assertions. It establishes that the original intervention fails the retained check and that the strengthened intervention passes it. The JSON and HTML receipts preserve the measured results and tested conditions. Embedded values must be escaped when creating HTML.

All monetary records are reference data. A forward repair prevents subsequent incorrect outcomes in its tested workload; it does not reverse prior charges.

## Optional server integration

The connected path uses Vercel route handlers as authenticated stage endpoints and n8n as its external workflow runner. A public request creates a bounded reference investigation, the n8n webhook starts its stages, and the workspace polls the stored run. Records survive Vercel function invocations in a configured n8n Data Table. The browser receives the investigation result and source references, never provider credentials.

```mermaid
flowchart LR
  Workspace[Connected investigation panel] --> Start[Vercel investigation API]
  Start --> Queue[n8n workflow webhook]
  Queue --> Stages[Authenticated server stages]
  Stages --> Research[Olostep cited research]
  Stages --> Kernel[Canonical reference verifier]
  Stages --> Table[n8n Data Table]
  Workspace --> Poll[Read stored run]
  Poll --> Table
  Kernel --> Proof[Campaign + witness + recovery receipt]
```

The workflow reproduces the incident, obtains research, challenges the first repair, reduces a surviving failure, verifies the strengthened policy, and completes the receipt. Stage transitions and stored evidence determine progress. A repeated callback must not create another research charge or silently skip verification. An incomplete campaign, failed research call, cancellation, or malformed saved proof cannot become verified recovery.

Olostep's explanation may describe a relevant failure mechanism and cite official references. It does not establish that an external provider caused the reference incident. Measured reference outcomes remain separate from retrieved facts and generated explanations. Only declared policy inputs execute; fetched page content and model output are not evaluated as code.

The connected path needs n8n and Olostep credentials, not Groq, Neon, or Vercel Sandbox. See [CONNECTED_INTEGRATION.md](CONNECTED_INTEGRATION.md) for setup and validation boundaries.

The repository also retains a separate source-repair integration using Vercel Workflow, Groq, Vercel Sandbox, and Neon. Its investigator, trusted provider, and independent HTTP verifier remain separated. It stays gated and must not be described as validated without its own account-backed checks. See [LIVE_INTEGRATION.md](LIVE_INTEGRATION.md).
