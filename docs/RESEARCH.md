# Research and related work

Research checked against public primary sources on 30 November 2026. Vendor pages describe published capabilities; they are not independent evaluations of those products.

## What already exists

| Source                                                                                | Relevant existing capability                                              | Decision for NIGHTSHIFT                                                                  |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [Resolve AI](https://resolve.ai/product/overview)                                     | Incident investigation and remediation                                    | Do not pitch autonomous on-call as a new category.                                       |
| [Traversal self-healing](https://www.traversal.com/agentic-capabilities/self-healing) | Candidate remediation and validation                                      | A proposed patch and green metric alone are insufficient.                                |
| [incident.io Investigations](https://incident.io/investigations)                      | Parallel hypothesis investigation and adversarial pressure-testing        | Avoid adding agents merely to make the architecture sound novel.                         |
| [Cleric: verifying production fixes](https://cleric.ai/blog/verifying-fixes)          | Independent auditing, generated checks, and examination of deeper defects | Verify the application’s state and business invariants outside the investigator.         |
| [Sentry Seer](https://docs.sentry.io/product/ai-in-sentry/seer/)                      | Issue analysis and fix workflows                                          | Make the demonstration more inspectable than a generated explanation.                    |
| [HolmesGPT](https://github.com/HolmesGPT/holmesgpt)                                   | Open-source investigation and tool integrations                           | Keep our implementation small enough for Vercel; do not reproduce a Kubernetes operator. |

The project’s proposed distinction is the combination of visitor-controlled incidents, actual experiment outcomes, deliberately labeled controls, transaction-level checks, and exportable evidence. It does not imply that no other product offers similar ideas.

## Evaluation foundations

- [Microsoft AIOpsLab](https://github.com/microsoft/AIOpsLab) combines application workloads, fault injection, telemetry, and agent evaluation. NIGHTSHIFT borrows this structure in a smaller controlled testbed.
- [Google SRE: Canarying Releases](https://sre.google/workbook/canarying-releases/) explains why meaningful comparisons need suitable metrics, attribution, and evaluation windows. We compare identical workloads and check correctness alongside HTTP outcomes.
- [Stripe: advanced error handling](https://docs.stripe.com/error-low-level) describes ambiguous outcomes after network failure and the need to preserve idempotency when retrying. The demonstration uses a synthetic gateway and ledger, not Stripe accounts or real card payments.
- [IBM: undo agents](https://research.ibm.com/blog/undo-agent-for-cloud) discusses reversible actions in cloud incident response. NIGHTSHIFT distinguishes reversible code promotion from irreversible historical side effects.

## Free deployment feasibility

- [Vercel Sandbox pricing](https://vercel.com/docs/sandbox/pricing): Hobby includes bounded usage and pauses creation after its allowance is exhausted. Check actual account access before promising live source execution.
- [Vercel Workflow pricing](https://vercel.com/docs/workflows/pricing): Hobby includes workflow allowances; completed artifacts are persisted in the application database.
- [Groq rate limits](https://console.groq.com/docs/rate-limits): free model token limits require a bounded agent loop and global capacity controls. Organization limits can differ.
- [Neon pricing](https://neon.com/pricing): a free development database is available. Free quotas do not imply unlimited public use.

## Competition requirements

The official [Homingo procedure](https://hackathon.homingo.co.in/how-it-works) requires a public GitHub repository and a short working demo video. A deployed website and deck are optional additions. The [Edition 01 page](https://hackathon.homingo.co.in/hackathons/edition-01) publishes a 6 December 2026, 11:59 PM IST cutoff.

The [Automation track](https://hackathon.homingo.co.in/tracks) emphasizes measurable outcomes, retries/idempotency/edge cases, and observability. Published judging covers problem fit, technical depth, reliability/evaluation, product experience, and communication, without numeric weights on the inspected pages.
