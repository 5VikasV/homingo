# Homingo submission checklist

Problem: **B3 — The AI on-call engineer**. Track: **Automation**.

Published cutoff: **6 December 2026, 11:59 PM IST**. The team captain submits through the [participant dashboard](https://hackathon.homingo.co.in/me). Sources: [official procedure](https://hackathon.homingo.co.in/how-it-works) and [Edition 01](https://hackathon.homingo.co.in/hackathons/edition-01).

## Required

- [ ] The public GitHub repository opens without authentication.
- [ ] README explains the actual execution method, setup, architecture, evaluation, and limits.
- [ ] AI development tools, runtime models where used, APIs, and libraries are disclosed.
- [ ] A short working video shows the real incident, campaign, witness, and repair checks.
- [ ] The video link opens without an access request.
- [ ] The team captain saves the submission before the deadline.

## Website and evidence

- [ ] The public Vercel deployment opens in a signed-out browser.
- [ ] Landing-to-workspace navigation and direct incident links work.
- [ ] Both payment and pricing incidents run without account credentials.
- [ ] Candidate stress failures and the reduced witness agree with executed results.
- [ ] The strengthened policy passes its retained witness and completed campaign.
- [ ] Exported regression tests run independently under Node.
- [ ] JSON/HTML receipts agree with the visible results and identify tested conditions.
- [ ] Desktop, tablet, phone, keyboard, and reduced-motion checks pass.
- [ ] Credentials, private telemetry, build output, and local environment files are absent from the public repository.
- [ ] The submitted commit, deployed site, and video describe the same product behavior.
- [ ] The optional server integration is described separately and is not advertised as validated without account-backed checks.

## Short project description

NIGHTSHIFT is a repair verification workspace that makes a fix prove itself. Visitors reproduce payment or pricing failures, test an apparent repair, and explore a stress map of generated conditions. When a repair still fails, NIGHTSHIFT reduces the incident to a small reproducible request sequence and turns it into a portable regression check. The verifier checks customer outcomes rather than trusting successful HTTP responses.

The main product runs an account-free reference system in the browser. Declared repair strategies, seeded conditions, independent checks, and exported evidence are executable. Do not describe this path as calling a runtime language model or operating arbitrary production systems.

## Initial customer

A small SaaS team without a dedicated SRE group needs operational changes it can inspect and test. The product hypothesis is that a reproducible failure witness and a regression artifact can make repair decisions easier to trust and reduce repeated manual investigation. Connecting approved telemetry and remediation adapters for a specific application stack is a subsequent deployment, not a capability to invent in the submission.

Use [SHOWCASE_SCRIPT.md](SHOWCASE_SCRIPT.md) to prepare the working video and [VALIDATION.md](VALIDATION.md) to report checks actually completed.
