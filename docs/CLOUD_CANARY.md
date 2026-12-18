# Explicit cloud repair validation

This opt-in check must run only after deploying the current API routes and publishing their n8n workflow. It creates one private synthetic email/password account, redeems a single-use invitation, confirms the deployed website recognizes its approved session, and starts exactly one charged repair through the normal `startAiRun` service.

```sh
npm test -- tests/ai-cloud-canary.test.ts --testNamePattern @ai-cloud-canary
```

After the payment check passes, a separate explicit opt-in validates model-generated source for a custom JSON contract:

```sh
npm test -- tests/ai-cloud-canary.test.ts --testNamePattern @ai-cloud-custom-canary
```

The custom check supplies a new weighted-item handler that incorrectly uses only its first item, two independently declared expected totals and an `order-independent` relationship. It selects no built-in incident source or repair. Its generated initial and final fixture counts are derived from the same contract generator and recorded in the evidence. The proof is limited to those declared examples and relationships; it does not infer arbitrary unknown business rules or establish correctness for all possible inputs. The payment filter continues to start only the payment check, and ordinary tests skip both paid checks.

Ordinary tests skip this check. It requires the configured database, authentication, OpenAI, Vercel Sandbox and n8n variables, plus `N8N_API_KEY` to verify the actual workflow execution status. Both local configuration and the deployed status endpoint must report rollout disabled. The private validation bypasses only the rollout switch using `requireAiConfiguration(true)`; it retains account approval, user/global quota admission, per-attempt model reservations, the six-attempt allowance and the existing $2 total validation budget.

The check polls durable state instead of advancing the workflow itself. No model, runner, Sandbox or workflow result is injected. Passing requires an n8n execution confirmed successful through its API, actual OpenAI response identifiers, a changed source module, failed original business checks, passing independent final checks, identical source hashes, a frozen final corpus and real receipts from the same Vercel Sandbox identity. Local receipts cannot satisfy it. The allowance is at most $0.18 in model reservations and one VM with the application's existing eight-minute execution bound.

The owner account, charged admission and model attempts remain for audit. Sessions are revoked. An ignored owner-readable `.local-data/cloud-validation/<check>/private-account.json` retains the synthetic account credentials; `redacted-evidence.json` contains only providers, identifiers, hashes, token/check counts and cleanup status. Failed checks never automatically retry, reset the budget or enable public rollout.
