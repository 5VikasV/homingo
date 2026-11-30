# Homingo submission checklist

Problem: **B3 — The AI on-call engineer**. Track: **Automation**.

Published cutoff: **6 December 2026, 11:59 PM IST**. The team captain submits on the [participant dashboard](https://hackathon.homingo.co.in/me). Source: [official procedure](https://hackathon.homingo.co.in/how-it-works) and [Edition 01](https://hackathon.homingo.co.in/hackathons/edition-01).

## Required

- [ ] Public GitHub repository opens without authentication.
- [ ] README explains the problem, running modes, setup, architecture, evaluation, and limitations.
- [ ] Models, APIs, libraries, and AI development tools are disclosed.
- [ ] Working demo video shows the actual system and correctly labels guided or live execution.
- [ ] Video link opens without an access request.
- [ ] Submission is saved in the dashboard before the deadline.

## Recommended additions

- [ ] Public Vercel website opens in a signed-out browser.
- [ ] Both incident scenarios can be exercised in guided mode without accounts.
- [ ] Live mode has passed the configured account smoke test before being advertised as available.
- [ ] Exported report agrees with the visible request and transaction results.
- [ ] Checks, build, and browser tests pass on the submitted commit.
- [ ] No secrets, production customer data, private telemetry, or `.env.local` files appear in the public repository.
- [ ] The submitted commit and video describe the same product behavior.

## Short project description

NIGHTSHIFT is an inspectable AI on-call repair laboratory. Visitors inject failures into a controlled checkout application and compare candidate interventions against the same workload. Independent business-level checks catch failures that HTTP dashboards can miss, including duplicate charges and cross-tenant pricing mistakes. Reports preserve the evidence, source identity, test outcomes, and uncertainty behind the recovery verdict.

Use the mode actually demonstrated when describing inference: guided mode executes predefined policies without an LLM; configured live mode calls the runtime model and executes candidate source in Vercel Sandbox.

## Customer and next step

The initial customer is a small SaaS team without a dedicated SRE group. The product hypothesis is that bounded, independently verified incident interventions can reduce manual investigation and make operational automation easier to trust. A next deployment would connect telemetry and approved remediation adapters for a specific application stack; this hackathon project does not claim those integrations already exist.
