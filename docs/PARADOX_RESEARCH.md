# NIGHTSHIFT PARADOX

PARADOX searches for a small change in circumstances that contradicts an apparently successful repair. It executes a checkout reference application and simulated payment, order, inventory, accounting and refund services. Its graphs, histories, financial records and counterexamples come from those executions. A provider-backed Sandbox receipt is separate evidence of isolated execution; the simulated services do not become real merchant systems when run in a VM.

## Research and practical adaptation

| Reference                                                                                                                                                                                                                                                                | Verified technique                                                                                                                                                                            | Adaptation and boundary                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Causality-Guided Adaptive Interventional Debugging, Microsoft Research](https://www.microsoft.com/en-us/research/publication/causality-guided-adaptive-interventional-debugging/) ([author PDF](https://www.microsoft.com/en-us/research/uploads/prod/2020/11/aid.pdf)) | AID combines predicate observations, temporal causal approximations and interventions to explain intermittent failures.                                                                       | PARADOX holds a seed and baseline fixed, changes declared conditions and executes removal controls. Its causal conclusions concern these controlled model experiments. It does not implement AID's statistical predicate-discovery or adaptive causal-graph algorithm.                                                         |
| [MR-Scout, DOI 10.1145/3656340](https://doi.org/10.1145/3656340) ([author preprint](https://scholar.henryhc.net/files/publications/2024/TOSEM-2024-MR-Scout-Preprint.pdf))                                                                                               | MR-Scout synthesizes metamorphic relations from developer-written tests.                                                                                                                      | NIGHTSHIFT automatically applies explicitly declared checkout relations: request reordering, repeated payment delivery and injective customer renaming. It compares observed per-currency financial effects and independent violations. It does not mine relations from arbitrary source repositories.                         |
| [CSnake, DOI 10.1145/3767295.3769373](https://doi.org/10.1145/3767295.3769373) ([author PDF](https://shangshu-qian.com/files/csnake_eurosys26.pdf))                                                                                                                      | CSnake studies cascading failures by connecting fault propagation evidence across traces.                                                                                                     | The Domino view follows recorded causal event identifiers through simulated services and links affected records to observed downstream violations. It does not discover production infrastructure dependencies or claim CSnake's compatibility/stitching analysis.                                                             |
| [Service-Level Fault Injection Testing, DOI 10.1145/3472883.3487005](https://doi.org/10.1145/3472883.3487005) ([author PDF](https://rohan.padhye.org/files/filibuster-socc21.pdf))                                                                                       | Service-level faults can systematically extend functional tests and support failure reduction under stated assumptions.                                                                       | The model schedules lost replies, delays, duplicate delivery and event reordering, then retains a bounded reduced failure. No arbitrary production service is intercepted.                                                                                                                                                     |
| [Elle](https://github.com/jepsen-io/elle)                                                                                                                                                                                                                                | Elle infers transactional dependencies from observed histories and detects cycles indicating consistency anomalies. Its documentation explicitly discusses incompleteness and interpretation. | NIGHTSHIFT checks record versions, read/write histories, financial conservation, fulfillment uniqueness, overselling, lost updates and dependency witnesses in its own model. This is a scoped business-history checker, not a full Elle implementation or a general serializability proof.                                    |
| [Identifying Test-Suite-Overfitted Patches through Test Case Generation, DOI 10.1145/3092703.3092718](https://doi.org/10.1145/3092703.3092718) ([author PDF](https://cs.brown.edu/people/qxin/papers/testgen_issta17.pdf))                                               | DiffTGen generates distinguishing tests that expose repairs which pass the original suite while remaining incorrect.                                                                          | A bounded search selects declared executable repair policies using public/training cases. Only after locking the selected policy does PARADOX evaluate separate generated withheld seeds. The independent observation checker judges business state. This is not general Java repair or DiffTGen source-level instrumentation. |

The Antithesis, Replay and TigerBeetle research and visual boundaries remain documented in [ADVERSARIAL_PLATFORM.md](ADVERSARIAL_PLATFORM.md). The neon-blue execution paths are original SVG/CSS, and product paths reference real results. No proprietary code, logos or assets from those platforms are included.

## Execution and evidence

1. A passing controlled baseline establishes the initial repair's behavior.
2. Seeded interventions vary latency, lost acknowledgements, concurrent copies, duplicate webhooks, event order and identity representation.
3. A discovered breaking point records the changed conditions and removal controls. Its minimality statement is limited to the tested domain.
4. Failure reduction removes request units while retaining the target invariant and preserved initial conditions. A finite evaluation budget does not establish global mathematical minimality.
5. Explicit policy mutations generate stronger candidates. Selection uses the public/training cases and counterexample; withheld inputs are evaluated after selection.
6. Declared metamorphic transformations check relationships across related inputs. The survival landscape executes its cells; it does not interpolate unexplored combinations into passing evidence.
7. A Repair Passport retains the recorded input corpus, source pins, observed outcomes, selected full traces, controls, differences and executable tests. Intermediate rejected-candidate search evaluations retain their policy/outcome summaries rather than every full trace.

The immutable checkout runtime remains `nightshift-replay/3.0.0`; its archived v2 support and previous workflows remain intact. The additional commerce model and observation oracle carry separate version identifiers. The combined policy fingerprint covers checkout key/retry/event behavior and explicit downstream service guards. Report configuration hashes also pin generator, orchestration, model and oracle versions.

The observation oracle derives violations from actual requests, returned values, payment records and timelines. It does not accept a repair label, a successful HTTP response, an existing `passed` property or a supplied check list as proof of correctness. The commerce checker separately inspects downstream records and read/write histories.

Displayed timings are logical model times. Execution duration is measured wall time and can vary. Independent branches start from retained fresh initial state rather than operating-system snapshots. The engine does not record arbitrary program runtimes or test an unrelated repository's deployed application.

## Repair Passport

`src/lib/paradox/passport.ts` creates a ZIP with no archive dependency. Export reexecutes the retained inputs and refuses changed verdicts, policy fingerprints, metamorphic relationships or mismatched source versions.

The ZIP includes:

- `passport.json`: configuration, controlled experiments, counterfactuals, withholding results and the exact proof scope.
- `fixtures.json`: every retained execution input and explicit checkout/service policy.
- `replay-runtime.mjs`, `paradox-commerce.mjs`, `paradox-oracle.mjs`: dependency-free executable sources.
- `policies/` and `patch.diff`: the actual compared declared policy sources.
- `traces/`: reexecuted baseline, breaking point, retained witness, removal controls, metamorphic pairs and a withheld stronger-repair trace. The manifest lists these trace identifiers; the remaining corpus is fully runnable from its fixtures.
- `regression.test.mjs`: built-in Node tests that reexecute invariants, observed histories, metamorphic relationships, withholding separation, fingerprints and the retained counterexample.
- `SHA256SUMS.txt`: file integrity checks. These are not a signed provider attestation.

Run the extracted passport using Node.js 26:

```sh
node --test --test-isolation=none regression.test.mjs
```

Node's [test-isolation option](https://nodejs.org/api/cli.html#--test-isolationmode) runs this single trusted corpus in the current Node process. The separate VM boundary supplies isolation for cloud checks. Requiring the complete expected test count prevents a successful process exit or one file-level result from being mistaken for execution of the whole corpus.

A browser-generated passport does not claim a real provider run. An optional isolated receipt must match its scenario, root seed, configuration hash, runtime/model/oracle versions and exact kernel, fixture and test-source hashes before it can be attached.

## Isolated Vercel execution

The existing optional source-repair Sandbox/Groq/Neon path remains preserved separately. PARADOX has its own bounded trusted-regression adapter and does not enable that older integration.

`POST /api/paradox/sandbox` accepts only `{scenario, seed}`. It checks the request origin and a strict 2 KB JSON bound. The server regenerates its own PARADOX corpus and test program; it accepts no uploaded JavaScript, commands, service URL, verdict or source text.

The actual Sandbox has one vCPU, a 60-second VM timeout, no persistence, no exposed ports and denied outbound network access. Only the trusted kernels, oracle, input fixtures and Node tests are written to it. Account credentials authenticate the control plane and are not passed into the VM environment. Provider output, exit code, complete test counts, source hashes and Sandbox identity determine the receipt. Cleanup runs on success and failure; hard VM expiry bounds a crashed caller.

Relevant provider documentation: [SDK](https://vercel.com/docs/sandbox/sdk/javascript), [authentication](https://vercel.com/docs/sandbox/concepts/authentication), [network firewall](https://vercel.com/docs/sandbox/concepts/firewall), [pricing and quotas](https://vercel.com/docs/sandbox/pricing). Sandbox authentication uses server-side Vercel OIDC, or a complete server-side access-token/team/project tuple. A configured identity alone is not proof that a provider run succeeded. No billing plan or spend setting is changed by the integration.

The API returns a small actual execution receipt. It does not return the full multi-megabyte trace archive in a serverless response. Passport traces are assembled in the browser from the retained model inputs.

## Durable quota and setup

The separate n8n Data Table stores a singleton compare-and-swap allowance: **two new isolated executions per UTC day and one active lease**. Each attempt is charged to that allowance before launching a VM. Expired attempts still count; a stale completion cannot overwrite a replacement lease. An exact previously completed configuration/source corpus reuses its receipt without launching another VM. Same-day provider transport failures remain explicit and are not retried automatically.

The table retains only bounded quota metadata and short receipts. It does not store the complete PARADOX reports or large trace bundles. Existing n8n investigation rows, their eight-start daily allowance, Olostep citations and the six callback stages remain unchanged.

```sh
# Read-only setup check. It does not run a Sandbox.
node --import tsx scripts/setup-paradox.ts --check

# Provision NIGHTSHIFT's separate table and singleton once.
node --import tsx scripts/setup-paradox.ts --provision
```

The setup script writes `N8N_PARADOX_TABLE_ID` only to the ignored owner-readable `.env.local`. It refuses a table with the wrong name/schema or duplicate singleton rows and does not reset an existing quota. Set the same identifier in Vercel's server environment. Keep `NIGHTSHIFT_PARADOX_SANDBOX_ENABLED=false` until an authenticated private check returns a genuine receipt; then enable public use. The existing server-only workflow secret can authorize that bootstrap request without publishing it to the frontend.

No OpenAI API credential or OpenAI service integration was found in the inspected repository. The older Groq model has an OpenAI-compatible endpoint and a model identifier beginning with `openai/`; those names do not establish an OpenAI API connection. PARADOX's declared policy search and independent business checks work without inventing an additional model provider. n8n and Olostep remain the existing real orchestration/research integrations.

## Impact and limits

Financial impact is computed from the simulated records and grouped by currency. The interactive exposure calculator applies user-supplied hypothetical volume to observed model behavior. It does not measure a merchant's production losses or convert between currencies. Risk dimensions can describe overlapping consequences and must not be presented as audited financial loss.

Finite checks establish the tested conditions, not universal reliability. Passing a withheld corpus does not prove a patch cannot overfit other unseen inputs. Model service operations and version/history anomalies cover the implemented protocol; arbitrary service code, distributed consensus, storage faults and production inventory are outside this version's scope.
