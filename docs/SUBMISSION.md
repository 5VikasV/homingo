# Homingo submission checklist

Problem: **B3 — The AI on-call engineer**. Track: **Automation**.

Published cutoff: **6 December 2026, 11:59 PM IST**. The team captain submits through the [participant dashboard](https://hackathon.homingo.co.in/me). Sources: [official procedure](https://hackathon.homingo.co.in/how-it-works) and [Edition 01](https://hackathon.homingo.co.in/hackathons/edition-01).

## Required

- [ ] The public GitHub repository opens without authentication.
- [ ] README explains the actual execution method, setup, architecture, evaluation, and limits.
- [ ] AI development tools, runtime models where used, APIs, and libraries are disclosed.
- [x] A short working video shows the actual deployed incident, campaign, witness, connected research, and repair checks.
- [x] The public video link opens without an access request.
- [x] The eight-slide pitch deck covers the problem, approach, architecture, results, partner roles, and scope.
- [x] The final video and pitch URLs returned HTTP 200 without an access request after the asset deployment.
- [ ] The team captain saves the submission before the deadline.

## Olostep post reminder

- [ ] After the Olostep integration works and before submitting, publish a LinkedIn or X post showing its useful role in NIGHTSHIFT and tag Olostep. Include the working website or video, and keep the public post link with the submission materials.

This post is required for the separate Olostep prize. The user requested a reminder during final submission preparation. See the [official partner requirements](https://hackathon.homingo.co.in/prizes).

The review-only [post draft](OLOSTEP_POST.md) is ready to adapt after the deployed workflow has passed. It has not been published.

## Pitch deck

Generate the eight-slide PDF locally with the free Python packages `reportlab` and `fonttools` installed:

```bash
python scripts/create-pitch-deck.py --build-verified --cloud-verified --sandbox-verified --unit-tests 140 --browser-tests 22 --output public/nightshift-pitch.pdf
```

The submitted output is `public/nightshift-pitch.pdf`. The final eight-slide deck covers PARADOX, counterfactual debugging, patch-overfitting detection, the executable Repair Passport, downstream business invariants and the real partner integrations. It reports the completed 6 December application checks (140 unit tests, 22 production browser checks and 192 execution branches), separately from the actual 5 December provider runs (93 payment and 82 pricing Passport checks). Set the verification flags only when those matching checks have actually completed; they are not inferred from configured credentials.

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
- [x] The deployed n8n workflow, Olostep sources, persisted run, and canonical verification result were exercised through the actual accounts using the private canary on 5 December.
- [x] The connected record distinguishes external research from observed reference checkout outcomes.
- [x] The enabled public connected flow passed its account-backed browser run after deployment on 5 December.
- [ ] The optional server integration is described separately and is not advertised as validated without account-backed checks.

## Short project description

NIGHTSHIFT is a repair verification workspace that makes a fix prove itself. Visitors reproduce payment or pricing failures, test an apparent repair, and explore a stress map of generated conditions. When a repair still fails, NIGHTSHIFT reduces the incident to a small reproducible request sequence and turns it into a portable regression check. The verifier checks customer outcomes rather than trusting successful HTTP responses.

The account-free product runs a reference system in the browser. Declared repair strategies, seeded conditions, independent checks, and exported evidence are executable. Its connected investigation uses n8n to coordinate server stages and retain history, with Olostep supplying cited research. Describe account-backed results only after their actual checks succeed. Neither path claims to repair arbitrary production systems.

## Initial customer

A small SaaS team without a dedicated SRE group needs operational changes it can inspect and test. The product hypothesis is that a reproducible failure witness and a regression artifact can make repair decisions easier to trust and reduce repeated manual investigation. Connecting approved telemetry and remediation adapters for a specific application stack is a subsequent deployment, not a capability to invent in the submission.

Use [SHOWCASE_SCRIPT.md](SHOWCASE_SCRIPT.md) to prepare the working video and [VALIDATION.md](VALIDATION.md) to report checks actually completed.

Final intended submission URLs: [website](https://homingo-olive.vercel.app/), [working video](https://homingo-olive.vercel.app/showcase.mp4), [pitch deck](https://homingo-olive.vercel.app/nightshift-pitch.pdf), and [public source](https://github.com/5VikasV/homingo). Both media URLs returned HTTP 200 with the correct content types, and their downloaded SHA-256 hashes match the release files.
