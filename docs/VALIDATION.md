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

Local captures are stored under the ignored `artifacts/qa/` directory. The production recording is available locally as `artifacts/nightshift-showcase.mp4` and `artifacts/nightshift-showcase.webm`, with `artifacts/nightshift-cover.png` as its cover. Stress-map, witness, and receipt frames were inspected after conversion. These files still require publication at an accessible video link. A public Vercel deployment and its signed-out behavior have not been verified during this local check.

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
| Updated connected-flow recording                               | Pending final public browser check and recording                                                                     |

The initial shell probe encountered a DNS restriction (`EAI_AGAIN`). A subsequent direct HTTP probe established the read-only account access recorded above. No credit-consuming research request or complete investigation is implied by those account checks. Provider values remain in the ignored local environment file and are not included in this validation record.

The account-backed stage canary separately exercised actual Olostep research, n8n Data Table read/write and conditional updates, and all six server stages. It found eight failing candidate conditions, reduced the failure to two requests, and checked all 32 strengthened conditions. Its trigger was deliberately replaced with a no-op, so it establishes the provider and server-stage path rather than an executed n8n Cloud workflow. The local receipt is `artifacts/connected-account-receipt.json`. It is explicitly tagged `server-canary`, excluded from public history and completed-result reuse, and withheld by the browser proof gate. It is not used as proof of Cloud orchestration.

Interface validation passed all 12 functional browser checks against the optimized production server, after the mode, cancellation, and orchestration-provenance controls were added. The run completed in 16.2 seconds. The connected tests use isolated research responses and canonical executed reference fixtures. They confirm progress, attribution links, receipt download, independently executed regression export, refresh, malformed-proof withholding, scenario changes, owner-capability cancellation, and 390-pixel layout. Their `connected-interface-*` captures are interface QA rather than account-backed recording evidence.

The eight-slide pitch is generated by `scripts/create-pitch-deck.py` at `artifacts/nightshift-pitch-deck.pdf`. It has been regenerated with `--cloud-verified` after the privately authenticated deployed workflow completed successfully. The review-only post draft is [OLOSTEP_POST.md](OLOSTEP_POST.md); no post has been published by this work.

The full deployed n8n Cloud run completed on 5 December 2026 against production deployment `9091691`. Execution `1` ran from `2026-12-05T13:29:11.961Z` to `2026-12-05T13:29:47.778Z` and reported success. Its stored reference investigation, `d807cb0e-ed04-4353-96d8-ec6c5adcbfe2`, used seed 1843 and records `n8n-cloud` provenance, 13 real stage events, fresh Olostep research with three official sources, a two-request witness, and all 32 strengthened conditions passing. The local receipt is `artifacts/connected-cloud-receipt.json`.

Public rollout has been enabled in the Vercel environment for the next deployment. The final public browser run and its recording remain pending; the private Cloud canary does not itself establish those user-interface checks.

Before public rollout, a live n8n compatibility check found that filtering the system creation timestamp with a full ISO value returned no current-day rows. The store now sends the supported `YYYY-MM-DD` cutoff, orders newest row identifiers first, and applies the precise timestamp cutoff in JavaScript. The live read returned both current-day rows after the fix; unit checks cover the compatible query and exact time filtering. This restores research reuse and the daily run allowance.
