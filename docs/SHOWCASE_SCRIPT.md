# Working showcase script

Target approximately two minutes. Show the actual running website, its generated requests, and the checks it executes. The reference application and repair strategies run in the browser; the recording must not imply production connectivity or runtime model calls.

| Time      | Screen action                                                      | Suggested narration                                                                                                                                   |
| --------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00–0:12 | Show the animated landing page and clear product promise.          | “Software breaks. NIGHTSHIFT makes a repair prove itself, including the customer outcome behind a successful response.”                               |
| 0:12–0:28 | Select Break a checkout; show the payment incident.                | “This reference checkout recorded a charge, lost the acknowledgement, and retried. One order now has more than one charge.”                           |
| 0:28–0:42 | Select Find a repair; show initial checks passing.                 | “A stable operation key fixes the ordinary retry cases. But the first passing repair is only a hypothesis.”                                           |
| 0:42–1:00 | Select Challenge the repair; explore the stress map.               | “Thirty-two generated workloads vary customer identity, acknowledgements, repeated requests, and concurrency. Every cell is an executed check.”       |
| 1:00–1:20 | Inspect a failed cell and its reduced witness.                     | “Two different orders can still share a delimiter-joined key. NIGHTSHIFT reduces the failure while preserving the same violated business rule.”       |
| 1:20–1:35 | Select Strengthen the repair; show the completed passing campaign. | “The unambiguous tuple key passes the retained faulty requests and all thirty-two generated conditions.”                                              |
| 1:35–1:48 | Save the regression test and show its file name.                   | “This is a portable check to keep. It contains the execution kernel and proves the earlier intervention fails while the strengthened version passes.” |
| 1:48–2:00 | Open the incident report, then briefly show the pricing scenario.  | “The receipt preserves the tested conditions and evidence. Pricing isolation is a second incident family, using the same verification approach.”      |

## Recording notes

- Record actual outcomes; do not substitute invented success, source, or progress.
- Keep the task readable at the recording resolution. Close private tabs and account pages.
- Use captions or narration to explain the customer's outcome before showing technical identifiers.
- Describe reduction as the smallest reproducer found within its budget, rather than a globally minimal proof.
- Publish the final video at a link judges can open without requesting access.
- Keep the public source commit, website, and recording aligned.

The automated recording run is intentionally separate from the normal browser suite:

```bash
mkdir -p artifacts
npm run test:browser -- --grep @showcase
```

Playwright writes a WebM under `test-results/`. Convert the completed recording with FFmpeg if an MP4 is required. Generated captures belong in the ignored `artifacts/` directory; a local file is not a published video link.

For a clean production capture, run `npm run build`, then `npm run preview -- --port 3001` in one terminal. In another terminal, set `PLAYWRIGHT_BASE_URL=http://localhost:3001` for the recording command. The completed captioned capture runs for 100.6 seconds; the narration table above provides a longer manual presentation.
