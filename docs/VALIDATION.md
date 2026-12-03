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
