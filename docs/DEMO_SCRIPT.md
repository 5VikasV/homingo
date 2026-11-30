# Working demo script

Target duration: approximately two minutes. Record the mode label and real results. If live credentials are unavailable, say “guided executable lab” and do not imply a model is making the decisions.

| Time      | Screen action                                                               | Suggested narration                                                                                                                                                                              |
| --------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0:00–0:12 | Show NIGHTSHIFT and its mode label.                                         | “NIGHTSHIFT is an on-call repair lab. Its job is to prove the application recovered, including the customer transactions behind a green dashboard.”                                              |
| 0:12–0:25 | Select Payment retries, then start the guided lab or a configured live run. | “This small checkout has a payment gateway and ledger. All transactions are synthetic. I can trigger the incident myself.”                                                                       |
| 0:25–0:42 | Inject the incident. Show evidence and the duplicated transaction.          | “The gateway recorded a charge but lost the acknowledgement. Checkout retried with a new key. A successful order now has multiple charges.”                                                      |
| 0:42–1:00 | Run investigation; inspect the timeout control.                             | “The obvious timeout adjustment avoids some unnecessary retries, but the independent transaction check still finds duplicates. HTTP success was already green; it is not our success criterion.” |
| 1:00–1:20 | Open the code comparison and verification results.                          | “The repair preserves tenant-and-order identity across retries. The same fault remains enabled while a separate verifier checks the outcome.”                                                    |
| 1:20–1:37 | Select Challenge the repair and show its new seed/results.                  | “Now we challenge the repaired version with new cases, including repeated orders and different tenants. This result comes from executing the checks.”                                            |
| 1:37–1:50 | Open Incident report and export the completed payment run.                  | “The receipt includes evidence, failed controls, tested source identity, and actual outcomes. It records what was tested without claiming arbitrary production correctness.”                     |
| 1:50–2:05 | Close the report, then select Tenant cache to preview the second scenario.  | “A second incident covers incorrect cross-tenant pricing, so the lab is not only an HTTP availability demo.”                                                                                     |

## Recording checks

- Use a clean browser without secrets, account email, access tokens, or private tabs visible.
- Show the current URL, readable mode label, failure, and final checks.
- Keep automatic execution waits in the recording or trim them honestly; do not replace results with fabricated success.
- An unvoiced screen recording can be accompanied by captions or this script. State whether a runtime model was called.
- Upload the final video somewhere judges can open without requesting access; verify the link in a signed-out session.
- Keep the public repository’s AI tools disclosure aligned with the mode shown in the video.

Automated local captures, when generated, are placed in the ignored `artifacts/` directory. Their existence does not imply that the video has been uploaded or that the submission is complete.

To create a captioned guided walkthrough using the browser test:

```bash
mkdir -p artifacts
npm run test:browser -- --grep @demo
```

The captured WebM is stored under `test-results/`. The captions explicitly identify guided execution and describe the recorded checks; they do not represent a live model transcript. Convert the final recording to MP4 with FFmpeg if the upload service requires it.
