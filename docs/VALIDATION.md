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

| Check                                                          | Status                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Server stage and provider boundary checks                      | Default suite: 85 checks passed, with one opt-in account check skipped                                              |
| Connected browser progress, errors, and persisted-run behavior | Six connected fixture checks passed after provenance and mode guards                                                |
| Connected source and credentials absent from browser responses | Public response and source boundaries checked; provider keys remain server-only                                     |
| Production build with connected routes                         | Optimized production build passed with all connected routes included                                                |
| n8n account read access                                        | Workflow list and Data Table list returned HTTP 200 on 5 December                                                   |
| Provisioned n8n investigation Data Table                       | Create returned HTTP 201; dedicated string-column schema configured                                                 |
| n8n callback credential                                        | Creation returned HTTP 200; no credential values included in evidence                                               |
| Provisioned n8n workflow                                       | Setup in progress; remains inactive until deployed callbacks are ready                                              |
| Olostep account balance                                        | Credit endpoint returned HTTP 200, usage allowed, 5,500 credits available                                           |
| Actual Olostep cited investigation                             | Account-backed stage canary returned accepted cited research                                                        |
| Actual Data Table storage and server stages                    | Canary completed all six stages in 37.76 seconds, with a two-request witness and 32 passing strengthened conditions |
| n8n Cloud workflow orchestration                               | Pending deployed-origin workflow check; the stage canary used a no-op trigger                                       |
| Deployed-origin complete reference investigation               | Pending account-backed check                                                                                        |
| Updated connected-flow recording                               | Pending complete validated flow                                                                                     |

The initial shell probe encountered a DNS restriction (`EAI_AGAIN`). A subsequent direct HTTP probe established the read-only account access recorded above. No credit-consuming research request or complete investigation is implied by those account checks. Provider values remain in the ignored local environment file and are not included in this validation record.

The account-backed stage canary separately exercised actual Olostep research, n8n Data Table read/write and conditional updates, and all six server stages. It found eight failing candidate conditions, reduced the failure to two requests, and checked all 32 strengthened conditions. Its trigger was deliberately replaced with a no-op, so it establishes the provider and server-stage path rather than an executed n8n Cloud workflow. The local receipt is `artifacts/connected-account-receipt.json`. This canary must not be reused or presented as proof of Cloud orchestration.

Interface validation passed all 12 functional browser checks against the optimized production server, after the mode, cancellation, and orchestration-provenance controls were added. The run completed in 16.2 seconds. The connected tests use isolated research responses and canonical executed reference fixtures. They confirm progress, attribution links, receipt download, independently executed regression export, refresh, malformed-proof withholding, scenario changes, owner-capability cancellation, and 390-pixel layout. Their `connected-interface-*` captures are interface QA rather than account-backed recording evidence.

The eight-slide pitch is generated by `scripts/create-pitch-deck.py` at `artifacts/nightshift-pitch-deck.pdf`. Its current Cloud workflow status remains pending. Regenerate with `--cloud-verified` only after the actual deployed workflow completes. The review-only post draft is [OLOSTEP_POST.md](OLOSTEP_POST.md); no post has been published by this work.
