# Connected investigations

The connected investigation coordinates a reference incident through actual n8n and Olostep accounts. n8n runs the stage workflow and stores history in a Data Table. Olostep supplies structured research with source links. Vercel route handlers execute the same canonical checkout verifier used by the browser and downloaded regression tests.

The first complete flow is payment retries; pricing uses the same stage contract. The integration does not need Groq, Neon, or Vercel Sandbox. Those accounts belong to the separate [source-repair integration](LIVE_INTEGRATION.md).

## What the result establishes

An Olostep explanation is external context, such as documented retry semantics or identity encoding guidance. Its cited pages do not prove that an external payment provider caused the reference failure. The retained workload, ledger/catalog outcomes, runtime identity, and policy fingerprints establish the verifier's result.

The stage order is:

1. **Reproduce:** execute the declared reference workload with the faulty policy.
2. **Research:** obtain a cited hypothesis and recommendation through Olostep.
3. **Challenge:** run the apparently successful repair through 32 generated conditions.
4. **Reduce:** retain a smaller request sequence that violates the same invariant.
5. **Verify:** check the strengthened policy against the retained witness and all 32 conditions.
6. **Complete:** preserve the result and allow its evidence to be inspected or exported.

Only the declared reference policies execute. Source text and model responses are data rather than executable instructions. A successful research request cannot declare a repair correct. An incomplete campaign or a failed stage is not verified recovery.

## Configure the accounts

Use the project's ignored `.env.local` for local values and Vercel's server environment settings for deployment. Actual keys must never appear in the public repository, a workflow export, a browser bundle, or a `NEXT_PUBLIC_` variable.

| Setting                        | Purpose                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| `APP_URL`                      | Public HTTPS origin of this website; the n8n workflow calls this origin.                  |
| `OLOSTEP_API_KEY`              | Olostep API key used only by server research.                                             |
| `N8N_BASE_URL`                 | n8n Cloud workspace origin.                                                               |
| `N8N_API_KEY`                  | Server-side access to the configured n8n resources.                                       |
| `N8N_WEBHOOK_URL`              | Production URL generated when the matching workflow is published.                         |
| `N8N_WEBHOOK_SECRET`           | Shared authentication secret for the workflow and internal stage callbacks.               |
| `N8N_DATA_TABLE_ID`            | Data Table that retains Nightshift investigation records.                                 |
| `N8N_WORKFLOW_ID`              | Workflow identifier retained by the setup helper.                                         |
| `N8N_CALLBACK_CREDENTIAL_ID`   | Identifier of n8n's callback credential; the shared secret stays in its credential store. |
| `NIGHTSHIFT_CONNECTED_ENABLED` | Rollout switch; leave disabled until actual account-backed validation succeeds.           |

The intended public application origin is `https://homingo-olive.vercel.app`. The deployed environment, workflow callbacks, and `APP_URL` must agree. A Cloud workflow cannot call a developer's `localhost` server.

The setup helper lives at `scripts/setup-connected.ts`; its checked-in workflow template is `integrations/n8n/nightshift-investigation.json`. Its check, provision, and activate operations are separate. Provisioning creates Nightshift's own Data Table and an inactive workflow. Activate only after the matching website callbacks are deployed and account-backed checks can complete.

The table has string columns `runId`, `scenario`, `seed`, `status`, `stage`, and `payload`. Its `createdAt` and `updatedAt` timestamps are n8n system columns rather than custom fields. The setup helper writes the created resource identifiers and webhook URL to the ignored local environment file. It leaves rollout disabled by default.

The workflow calls authenticated internal stages in order; polling reads the retained investigation. Keep provider account keys in their credential stores or server environment, not hardcoded in exported workflow JSON. The shared callback credential belongs in n8n's credential store, while the template refers to it by identifier.

The setup commands are:

```bash
node --import tsx scripts/setup-connected.ts --check
node --import tsx scripts/setup-connected.ts --provision
```

After deploying the matching routes and server environment, publish the workflow:

```bash
node --import tsx scripts/setup-connected.ts --activate
```

Keep public rollout disabled in Vercel during the first canary. The authenticated internal start route and internal callbacks work with configured credentials while the public rollout switch is false. Read that stored canary with the same server authentication, confirm the actual n8n execution and Olostep evidence, and enable public rollout only after the full result passes. The activate helper updates local rollout settings; that local change does not update Vercel's environment automatically.

## API contract

- `GET /api/investigations/status` reports configuration and rollout readiness. Configuration booleans are not evidence that a cloud account has authenticated successfully.
- `POST /api/investigations` accepts a supported scenario and unsigned integer seed, creates or reuses a bounded investigation, and returns an identifier with its current record.
- `GET /api/investigations/[id]` reads that investigation's stored progress and results.
- `DELETE /api/investigations/[id]` cancels an active run only for its creating browser, using the capability cookie and a same-origin request.
- `POST /api/investigations/internal/start` starts a privately authenticated canary before public rollout. Its existence does not expose the callback secret to the browser.
- `POST /api/investigations/internal/[stage]` is an authenticated workflow callback. Callers cannot choose arbitrary research URLs or executable code.

The public response contains research attribution, reference observations, stage events, and verified artifacts. It must omit account credentials and raw provider error payloads.

## Credit and execution bounds

Olostep currently documents 20 credits per Answers request. Research is reused where possible instead of being charged on every poll. New connected investigations have a daily allowance, and repeated stage callbacks must be idempotent. The interface reports an incomplete or failed request honestly when an account, execution deadline, or configured limit prevents completion.

Do not configure automatic top-ups or upgrade a paid plan to make a check pass. n8n's existing plan limits and the actual account's Olostep credit balance still apply. The integration does not automatically enable continuous scheduled monitoring before a complete on-demand run is validated.

## Validation and submission

First run backend checks and browser interaction checks using isolated provider fixtures. Then complete an actual account-backed investigation against the deployed origin. Verify that the n8n execution exists, the Data Table retains the run after a refresh, Olostep returns usable cited sources, and the canonical campaign/witness results agree with the visible receipt. Execute a downloaded regression file independently under Node.

Mocked browser responses establish interface behavior. A successful local build establishes deployable code. Neither establishes that the cloud workflow or provider key worked. Completed results belong in [VALIDATION.md](VALIDATION.md), with the account-backed check listed separately.

After the useful Olostep integration works, publish the requested LinkedIn or X post and tag Olostep for the separate partner prize. The reminder is retained in [SUBMISSION.md](SUBMISSION.md). Publishing that post remains a user action.

Primary references: [Olostep Answers](https://docs.olostep.com/features/answers), [n8n API authentication](https://docs.n8n.io/api/authentication/), [n8n Data Tables](https://docs.n8n.io/data/data-tables/), and [official partner requirements](https://hackathon.homingo.co.in/prizes).
