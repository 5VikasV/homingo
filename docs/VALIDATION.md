# Validation record

Checks completed for the redesigned landing page, browser workspace, shared execution kernel, stress campaigns, and regression artifacts on 3 December 2026.

| Check                                   | Status                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Kernel and existing server tests        | `npm test`: 54 tests passed                                                                        |
| TypeScript validation                   | `npm run typecheck` passed                                                                         |
| Production build                        | `npm run build` passed; `/` and `/workspace` included                                              |
| Landing and workspace browser checks    | Six functional checks passed in the complete Playwright run                                        |
| Production browser checks               | Landing and full payment/witness/export flows passed against the optimized production server (2/2) |
| Desktop, tablet, and phone inspection   | Captured and inspected at 1440, 834, and 390 pixels; no document overflow                          |
| Reduced motion and unavailable WebGL    | Entry and repair flow passed with reduced motion and blocked WebGL                                 |
| Regression artifact executed under Node | Browser-downloaded `.mjs` executed successfully with three built-in Node assertions                |
| Captioned showcase recording            | Production flow recorded and inspected; 100.6 seconds at 1440×1000, exported as MP4 and WebM       |

## Observed checks

The browser suite exercised the canonical landing preview, entry into both incident scenarios, initial repair acceptance, a completed stress campaign with a genuine failure, reduction to two requests, and strengthened recovery across all 32 conditions. The downloaded JSON and hidden-failure HTML receipt were checked against the visible result. The portable regression file was downloaded through the interface and run under Node.

Persistence checks restored a verified incident after refresh and from the incident notebook. A deliberately damaged saved campaign was downgraded to a paused result. A slow-start campaign was paused before a new scenario was selected; late results did not replace the new incident. Source inspection, evidence filtering, Escape, modal focus containment, and focus return were exercised. Rendered text, metadata, and downloaded artifacts were scanned for unwanted public wording.

The execution tests check that policy names do not determine success, request and starting-state identity survive reduction, concurrent groups remain intact, and exported tests use the same kernel. Passing campaigns must agree with their recorded cell outcomes.

Local captures are stored under the ignored `artifacts/qa/` directory. The original 3 December recording used the canonical showcase filenames. Those files have since been replaced by the account-backed connected recording described below; `artifacts/nightshift-cover.png` remains the current cover. Stress-map, witness, and receipt frames were inspected after conversion. At that original local check, external video publication and public Vercel behavior remained unverified; the later connected validation below records subsequent deployment checks.

The account-free path evaluates declared policies in a reference application. Gateway latency is modeled application time; compute duration is measured. Its checks establish behavior for retained inputs and conditions rather than arbitrary production correctness.

## Separate cloud boundary

The optional server integration has not been exercised with real Groq, Neon, or Vercel Sandbox credentials during this redesign. It stays gated until those accounts and its independent checks are configured. Local execution and build results do not imply successful cloud source repair.

## Connected investigation validation — 5 December 2026

The n8n and Olostep path is a separate integration from the earlier source-repair stack. The table below records its own checks. Earlier browser results and the existing recording do not establish that this added path has run against the actual accounts.

| Check                                                          | Status                                                                                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Server stage and provider boundary checks                      | Default suite: 86 checks passed, with one opt-in account check skipped                                               |
| Connected browser progress, errors, and persisted-run behavior | Six connected fixture checks passed after provenance and mode guards                                                 |
| Connected source and credentials absent from browser responses | Public response and source boundaries checked; provider keys remain server-only                                      |
| Production build with connected routes                         | Optimized production build passed with all connected routes included                                                 |
| n8n account read access                                        | Workflow list and Data Table list returned HTTP 200 on 5 December                                                    |
| Provisioned n8n investigation Data Table                       | Create returned HTTP 201; dedicated string-column schema configured                                                  |
| n8n callback credential                                        | Creation returned HTTP 200; no credential values included in evidence                                                |
| Provisioned n8n workflow                                       | Workflow published and active; execution 1 completed successfully on 5 December                                      |
| Olostep account balance                                        | Credit endpoint returned HTTP 200, usage allowed, 5,500 credits available                                            |
| Actual Olostep cited investigation                             | Deployed Cloud run accepted fresh research with three official sources                                               |
| Actual Data Table storage and server stages                    | Canary completed all six stages in 37.76 seconds, with a two-request witness and 32 passing strengthened conditions  |
| n8n Cloud workflow orchestration                               | Privately authenticated deployed run passed; execution 1 succeeded in 35.8 seconds                                   |
| Deployed-origin complete reference investigation               | Passed at the production origin: n8n-cloud provenance, 13 events, two-request witness, 32/32 strengthened conditions |
| Updated connected-flow recording                               | Actual public Cloud flow recorded and inspected; 96.0 seconds, 1440×1000 H.264 MP4 and original WebM                 |

The initial shell probe encountered a DNS restriction (`EAI_AGAIN`). A subsequent direct HTTP probe established the read-only account access recorded above. No credit-consuming research request or complete investigation is implied by those account checks. Provider values remain in the ignored local environment file and are not included in this validation record.

The account-backed stage canary separately exercised actual Olostep research, n8n Data Table read/write and conditional updates, and all six server stages. It found eight failing candidate conditions, reduced the failure to two requests, and checked all 32 strengthened conditions. Its trigger was deliberately replaced with a no-op, so it establishes the provider and server-stage path rather than an executed n8n Cloud workflow. The local receipt is `artifacts/connected-account-receipt.json`. It is explicitly tagged `server-canary`, excluded from public history and completed-result reuse, and withheld by the browser proof gate. It is not used as proof of Cloud orchestration.

Interface validation passed all 12 functional browser checks against the optimized production server, after the mode, cancellation, and orchestration-provenance controls were added. The run completed in 16.2 seconds. The connected tests use isolated research responses and canonical executed reference fixtures. They confirm progress, attribution links, receipt download, independently executed regression export, refresh, malformed-proof withholding, scenario changes, owner-capability cancellation, and 390-pixel layout. Their `connected-interface-*` captures are interface QA rather than account-backed recording evidence.

The eight-slide pitch is generated by `scripts/create-pitch-deck.py` at `artifacts/nightshift-pitch-deck.pdf`. It has been regenerated with `--cloud-verified` after the privately authenticated deployed workflow completed successfully. The review-only post draft is [OLOSTEP_POST.md](OLOSTEP_POST.md); no post has been published by this work.

The full deployed n8n Cloud run completed on 5 December 2026 against production deployment `9091691`. Execution `1` ran from `2026-12-05T13:29:11.961Z` to `2026-12-05T13:29:47.778Z` and reported success. Its stored reference investigation, `d807cb0e-ed04-4353-96d8-ec6c5adcbfe2`, used seed 1843 and records `n8n-cloud` provenance, 13 real stage events, fresh Olostep research with three official sources, a two-request witness, and all 32 strengthened conditions passing. The local receipt is `artifacts/connected-cloud-receipt.json`.

Public rollout is enabled in production deployment `428f189`. The opt-in account-backed public Playwright check passed in 24.2 seconds using seed 1842. Together with the 12 isolated functional checks, this establishes 13 browser checks. The separate connected recording has completed; the private Cloud canary is kept distinct from the public user-interface check.

Before public rollout, a live n8n compatibility check found that filtering the system creation timestamp with a full ISO value returned no current-day rows. The store now sends the supported `YYYY-MM-DD` cutoff, orders newest row identifiers first, and applies the precise timestamp cutoff in JavaScript. The live read returned both current-day rows after the fix; unit checks cover the compatible query and exact time filtering. This restores research reuse and the daily run allowance.

The public browser check exercised the enabled connected flow against `https://homingo-olive.vercel.app`, including accepted source links and a complete matched 32-condition proof. Its browser session required no provider-account login.

The final recording ran one fresh public Cloud investigation with seed 32127 and run identifier `bfe3fbd7-d259-4615-ac63-112114835bf6`. The actual stored result contains `n8n-cloud` provenance, 13 events, three attributed official sources, a two-request witness, and 32/32 strengthened conditions passing. Its research was explicitly reused from the earlier investigation, confirming the compatible history query and cache path. The downloaded JSON receipt passed scope/copy/proof checks, and the downloaded regression executed under Node with three passing assertions and zero failures.

The captioned recording passed its browser run, and landing, research, campaign, witness, and export-result frames were inspected. Local media: `artifacts/nightshift-showcase.mp4` (96.0 seconds, 1440×1000 H.264, 3,005,970 bytes) and `artifacts/nightshift-showcase.webm`. Evidence: `artifacts/nightshift-connected-receipt.json`, `artifacts/nightshift-connected-regression.mjs`, and `artifacts/connected-regression-output.txt`.

Final media URLs are [working video](https://homingo-olive.vercel.app/showcase.mp4) and [pitch deck](https://homingo-olive.vercel.app/nightshift-pitch.pdf). Both were verified against production deployment `332a575`: HTTP 200, correct `video/mp4` and `application/pdf` content types, and downloaded SHA-256 hashes matching the local release files. The 390-pixel homepage footer exposes both links without document overflow. The read-only check started no Cloud investigation. Evidence is saved in `artifacts/public-assets-validation.json`, with the phone capture at `artifacts/qa/public-footer-phone.png`.

The deployed pricing investigation also completed through the authenticated n8n Cloud workflow with seed 1842. Its receipt records `n8n-cloud` provenance, 13 stage events, three official research sources, a two-request witness, and all 32 strengthened conditions passing. The actual result is retained separately as `artifacts/connected-cache-cloud-receipt.json`; this was an account-backed workflow check rather than another browser interaction case.

## Adversarial execution upgrade — 5 December 2026

The upgrade preserves the fixed 32-condition baseline and adds a separate seeded event scheduler, generated exploration, real domain-state timelines and version-specific archived replay. Research, implementation boundaries and CI setup are recorded in [ADVERSARIAL_PLATFORM.md](ADVERSARIAL_PLATFORM.md).

- `npm test`: 108 passing checks; one live-account test remains opt-in.
- `npm run check:adversarial`: 192 generated branches verified, with complete input/configuration evidence retained under ignored `artifacts/adversarial/`.
- An additional seed sweep executed 1,280 stronger-policy branches across payment and pricing scenarios, with zero business-invariant failures. This finite sample is not an exhaustive correctness claim.
- The production build compiles all application and API routes. Archived v2 outcomes, matching source fingerprints and executable Node regression exports are covered by compatibility checks.
- Source and built client assets were checked against locally configured credentials: no exact credential matches were found. `.env.local` remains ignored with owner-only permissions.
- Desktop, phone, reduced-motion, generated replay, first-violation inspection, independent regression execution, custom-seed persistence and stripped-trace history are covered by browser checks. The optimized production server passed all 17 functional browser checks; account-backed and recording runs remain separately opt-in. Deployed-account results are recorded separately after release verification.

The existing video and pitch retain the earlier working workflow; the new execution lab is directly accessible at `/workspace?view=simulation`. No account-backed v3 result is inferred from an isolated interface test.

### Deployed v3 release

Release `46a723e21f9155649bf4aadce72f2c7b1255b830` reached READY on the existing Vercel production project. [Its GitHub verification run](https://github.com/5VikasV/homingo/actions/runs/47535735827) completed successfully, including build, types, unit tests and the 192-branch evidence corpus.

Three additional browser checks passed against `https://homingo-olive.vercel.app`: the new landing and generated execution lab with an archived v2 proof, plus actual n8n Cloud payment and pricing investigations. Neither connected check intercepts provider requests or supplies stored verdicts. Both completed all six stages, retained 13 progress events, and returned a verified v3 proof.

| System   | Stored investigation                   | Research sources | Initial generated violations | Stronger baseline | Stronger generated |
| -------- | -------------------------------------- | ---------------- | ---------------------------- | ----------------- | ------------------ |
| payments | `71d92b3f-56c0-4657-9fc0-ca01bc347e6c` | 4                | 22/24                        | 32/32             | 24/24              |
| cache    | `eeb36e2c-7cd5-4343-bad4-d98f5472cfbb` | 3                | 12/24                        | 32/32             | 24/24              |

Account evidence is retained locally at `artifacts/adversarial-live-payments.json` and `artifacts/adversarial-live-cache.json`; deployed screenshots are under `artifacts/qa/deployed-*`. The older public payment record `dda0bb4a-4e06-4a29-aa83-df7e96d0464c` remained completed and verified against its recorded v2 kernel, with current-version status explicitly false. No new account starts are needed to inspect these saved records.

The final release checks establish 108 passing unit tests, 17 optimized-production functional browser tests and three deployed browser checks. The preserved optional Sandbox source-repair path was not newly account-tested by this upgrade.

## PARADOX release verification — 5 December 2026

The additive PARADOX engine preserves the current checkout runtime and both archived receipt paths. It adds controlled interventions, observed upstream verification, independently checked simulated service state, bounded repair search, withheld checks, metamorphic relations and portable evidence.

- `npm test`: 140 checks passed; one account test remains opt-in.
- `npm run build`:passed with the PARADOX page and `/api/paradox/sandbox` route. The deployed function trace includes all three trusted portable runtimes.
- Optimized-production browser suite: 22 functional checks passed; recording and account-start checks remain separate opt-in runs. New coverage includes paired interventions, exact fixture replay, Passport ZIP extraction and Node execution, business-history contradictions, withheld checks, mobile/reduced-motion access, persistence and malformed/stale Sandbox receipts.
- Independent seed sweep: 40 investigations and 4,019 actual executions completed with no failed stronger-policy holdout/metamorphic/retained-witness checks. This is finite evidence over the declared model.
- The new n8n table is separate from investigation history. Its singleton compare-and-swap record enforces two isolated launches per UTC day, one active lease and exact-corpus cached receipts.

A privately authorized request performed an actual Vercel Sandbox execution before public rollout. It ran the trusted payment Passport corpus with a 1 vCPU VM, denied network access, a 60-second VM lifetime and 45-second command bound. The observed receipt records **93 passed, 0 failed, exit 0**, complete corpus true, five source/fixture checksums and Sandbox name `nightshift-paradox-491a2631-a1ed-4473-923d-18f5209806cc`. Completion timestamp: `2026-12-05T17:13:31.511Z`. The VM cleanup path ran after execution; its hard lifetime also bounds it. Receipt: `artifacts/paradox-sandbox-payments.json`.

This establishes real isolated reference execution, not real merchant service transactions. Public deployment and cached-receipt checks are recorded separately after rollout.

The deployed pricing corpus also completed inside a fresh Vercel Sandbox: **82 passed, 0 failed, exit 0**, complete true. Sandbox `nightshift-paradox-f44d2c43-9255-46c1-ab0e-753cb0943651`, completed `2026-12-05T17:22:59.047Z`. Receipt: `artifacts/paradox-sandbox-pricing-production.json`. The deployed payment request reused its exact matching earlier receipt (`reused:true`) without consuming another VM launch. Both corpora retain all five runtime/fixture/source checksums. Public rollout is enabled only after those real checks; standard server-side token authentication is used because managed OIDC was not configured for this project. Credentials remain server-only.


## Final submission deck — 6 December 2026

The eight-slide public pitch was refreshed to match PARADOX and the final walkthrough. It covers the controlled baseline/intervention/isolation/withheld-check/Passport flow, the three flagship features, simulated downstream business checks and the separate browser, n8n/Olostep and Vercel Sandbox paths. The displayed 140 unit checks, 22 optimized-production browser checks and 192 execution branches were completed against the latest application release on 6 December. The 93-payment and 82-pricing isolated checks remain explicitly dated to their actual 5 December Sandbox executions. The deck makes no claim of arbitrary production repair or universal correctness.

All eight PDF pages were rendered and visually inspected. Text extraction confirmed the updated feature and evidence content. The public asset is `public/nightshift-pitch.pdf`; its generator is `scripts/create-pitch-deck.py`.
