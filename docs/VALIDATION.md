# Validation record

Validated locally on 30 November 2026 using Node.js 26.7.0.

| Check | Result |
| --- | --- |
| `npm test` | 29 passing tests across three files |
| `npm run build` | Production build and TypeScript validation pass |
| `npm run test:browser` against the production server | Three passing browser tests; recording test intentionally skipped in the normal suite |
| Captioned demo recording | Separate recording test passes; 53.92-second MP4 generated |
| `npm audit --json` | Zero reported vulnerabilities at validation time |

The browser suite exercises both incident scenarios, rejected controls, repair verification, a fresh challenge, refresh persistence, an actual downloaded JSON report, and a 390-pixel viewport without document overflow. The payment flow checks for browser runtime errors.

Engine tests cover multiple seeds, repeated and concurrent requests, tenant/currency identity, source hashes, and distinct evidence identifiers across experimental branches. Backend tests include actual local HTTP execution of the same service harness used by the Sandbox integration, ownership/origin checks, disabled live-mode gates, and rejection of unsafe policy modules.

## Execution limits

The guided browser model is validated. It applies known policies and makes no AI calls. Its latency measurements are explicitly modeled.

The live cloud path is implemented but has not been exercised with real Groq, Neon, or Vercel Sandbox credentials in this environment. Its readiness gate remains disabled until the owner connects those accounts and completes the documented smoke test. Local HTTP tests do not establish successful cloud operation.

The video is available locally at `artifacts/nightshift-guided-demo.mp4`; screenshots are in `artifacts/qa/`. These generated files are excluded from source control and deployment uploads.
