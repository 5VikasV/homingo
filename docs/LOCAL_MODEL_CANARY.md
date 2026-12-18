# Explicit model validation with local execution

This check exercises one real account-approved repair run with the configured OpenAI provider and the actual portable SES source runner. It does not call n8n or Vercel Sandbox and cannot establish a cloud execution certificate.

It is skipped by ordinary tests. The explicit opt-in is:

```sh
npm test -- tests/ai-model-local-canary.test.ts --testNamePattern @ai-model-local-canary
```

The run can make up to six model requests, each reserving $0.03. The existing per-run and $2 total validation ledger apply before every request. It admits one synthetic approved account through the same transactional AI and Sandbox daily quotas; it never resets or deletes charged ledger rows.

The assertions require an observed baseline failure, real provider response identifiers, an actual changed source module, passing diagnostic and independent final checks, and final **rejected** status because execution used `local-process`. Passing local checks must never be presented as a Vercel Sandbox or n8n result.

Only the synthetic account is used. Its password is retained in an ignored owner-readable `.local-data/model-validation/<run>/private-account.json` so the durable proof and charged admission retain an account owner. Sessions are revoked at the end. A separate owner-readable `redacted-evidence.json` records hashes, providers, token counts, reserved allowance and check totals, without credentials, source, request bodies, invitation codes or full provider responses. The charged run, model attempts and quota rows remain for audit. Failed or incomplete checks do not automatically retry.
