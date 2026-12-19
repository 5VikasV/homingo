# Observed AI repair validation

Validated on 18 December 2026 against `https://homingo-olive.vercel.app`. These are retained execution outcomes from the deployed service, not configuration checks.

| Target                       | Actual model actions                                    | Final corpus                               | Final business checks | n8n execution  |
| ---------------------------- | ------------------------------------------------------- | ------------------------------------------ | --------------------- | -------------- |
| Payment retry handler        | Inspect → patch → generated experiment → stronger patch | 16 freshly committed fixtures              | 64 passed, 0 failed   | 11, successful |
| Custom weighted-cart handler | Generated patch                                         | 8 transformations of two declared examples | 16 passed, 0 failed   | 12, successful |

[Payment receipt](https://homingo-olive.vercel.app/share/ai/mId6TEYKx80XxKrwsSHrtFHe_6D5oicZ4XcaJK8rRcw) · [Custom-handler receipt](https://homingo-olive.vercel.app/share/ai/OdUSauqRwCNFapTN7EhLp-w3mX94VcPJ-ssPJttkvVg)

The payment investigation first reproduced duplicate charges, then rejected an initial generated repair: it passed its original diagnostic but failed 16 business checks in the independent corpus. A real requested experiment produced new inputs and observations. The subsequent generated source passed both diagnostics and a newly committed final corpus. Its receipt retains the earlier rejected source and counterexamples.

The custom handler was separately supplied as JavaScript with two expected weighted totals and an order-independent relationship. Its result establishes those examples and transformations; it does not infer unspecified business rules.

Both investigations used signed-in, invitation-approved synthetic accounts, durable personal/global admission and per-request model reservations. Each reused one actual Vercel Sandbox across all execution steps. All source, installed-source, canonical fixture and runtime fingerprints matched the retained records; complete OpenAI responses and successful n8n executions were observed. Prior failed validation charges were retained.

Both owner-only Passports downloaded successfully. Their source/corpus fingerprints, checksums and receipts passed validation. The payment bundle replayed five regression corpora, including eight failing fixtures for the earlier repair; the custom bundle replayed three. All eight standalone Node subtests passed with a credential-free child environment.

Explicitly published copies were readable without an account and produced byte-identical Passports. Anonymous access to private records and downloads returned 401. Publishing and reading did not change provider usage. Temporary authenticated sessions were revoked after inspection. Read-only publication expires seven days after creation and can be revoked separately.

The database account canary exercised two real registrations, sign-ins/sign-outs, password hashes, invitation email binding and single-use enforcement, ownership isolation, and racing idempotent admission. A separate SELECT-only Neon check confirmed canonical corpus hashing survives actual JSONB property reordering, while changed values or array order change the hash.

Release checks: 234 automated unit/integration checks, 28 production-build browser checks, TypeScript, production build, and the existing 192-branch adversarial verification passed. Paid/account checks remain explicit opt-ins so ordinary tests do not spend credits. Dependency audit reported zero known vulnerabilities. Credential scans found no configured secrets or database passwords in source or compiled/public files; production file traces exclude private environment and local evidence files.

At the 18 December validation, the deployed owner-selected shared isolated-admission ceiling was eight per UTC day; fresh setup defaulted to two. Each account had one AI/isolated admission per day and one active expensive action. The six-model-request, three-candidate and US$2 total initial-validation ceilings were enforced. Current admission limits are documented in [ACCOUNT_ACCESS.md](ACCOUNT_ACCESS.md); changing them does not erase these historical outcomes or prior charges. Checksums establish integrity; they are not a signed provider attestation.
