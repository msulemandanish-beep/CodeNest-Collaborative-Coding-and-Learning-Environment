# CodeNest reliability audit

Updated 13 September 2026 for the public private-learning pilot.

## Resolved findings

| Area | Observed problem | Resolution | Verification |
| --- | --- | --- | --- |
| Practice editor | After a Learning Mode submission, returning to Practice Mode could leave both editors read-only. | Editor locking now depends on both the Learning route and submitted state. Monaco also receives read-only option changes directly. | Automated Chrome test types in the plain and Monaco editors after a submission, reloads, and confirms the frozen submission did not change. |
| Workspace saving | Submitted challenge state prevented later live-file saves even though the submission is stored separately. | Live room updates continue after submission; the immutable submission remains a separate snapshot used for evaluation. | Browser tests edit after submission and compare the unchanged frozen snapshot. |
| Learning navigation | “Finish & return to practice” cleared the task but did not reliably leave the Learning route. | The action now clears the challenge, opens Practice Mode, and confirms that editing is available. | Covered by the real cached-AI generation and evaluation journey. |
| Local AI setup | The setup choice was stored only for one room and one tab session, causing repeated setup prompts. | The choice is now stored once per browser profile and applies to every room. | A fresh tab with empty session storage does not show setup again. |
| Saved model restore | A completed model cache could appear unavailable after reload until setup was opened manually. | CodeNest inspects the browser cache on room entry and automatically loads a previously enabled tutor into memory. | A full page reload restored the cached 880,931,516-byte model with zero model requests. |
| Partial model download | Interrupted files were retained but the setup action did not clearly say that it would resume. | Setup reports saved bytes and labels the action as resuming the download. File ranges and hashes are still verified before readiness. | Model-download tests cover resume, bad ranges, hash failure, cancellation, and zero-fetch cache reuse. |
| Slow or stuck inference | Tutor answers, task generation, and evaluation had limited progress feedback and no direct stop control. | Elapsed time, bounded inference, stop controls, and recovery messages were added. Completed model files and frozen submissions remain safe. | Real local generation/evaluation passed; source checks cover all updated entry points. |
| AI error recovery | GPU reset, memory exhaustion, timeout, and missing-cache errors were opaque or could be mistaken for task-validation failures. | Device-specific recovery messages were added, and AI execution errors are kept separate from generated-task validation errors. | Unsupported-device and reviewed-hint journey passed; a real WebGPU run completed. |
| Setup cancellation | Skipping setup could leave model work running, and a direct cancel handler could receive the UI event as its message. | Skip now terminates current AI work; cancel uses an explicit handler and retains completed files. | Source validation passed after the handler repair. |
| Collaborator cursor | Cursor notices could use an old room snapshot and show “A teammate” after member data had loaded. | Cursor events now read the latest member list. | Exercised during the three-user collaboration journey. |
| Test reliability | AI and account journeys could check a route before authentication or cache restoration completed. Repeated suites exhausted the local emulator's normal login quota. | The validators now wait for stable states. Local test auth counters and synthetic MFA state were reset with the emulator stopped before the final suite. Production quotas were not changed. | The initial full suite passed. The final suite result is recorded below. |
| API transport headers | Static pages returned HSTS, while direct JSON and OAuth redirect responses did not consistently repeat it. | API JSON and redirects now return HSTS, no-sniff, no-referrer, and no-store headers. | Live response checks cover health, auth configuration, and the Google OAuth start redirect. |
| Restore races | Cancelling during cache inspection could restart AI; room changes during inference could replace an active engine. | Cancel invalidates pending restores; ready and thinking engines are reused across room mounts. | Controlled lifecycle tests verify no restart/download after cancellation and preservation of an active answer. |
| Stalled initialization | A stopped or timed-out worker could leave its initialization promise pending and prevent future setup. | Initialization now settles on abort and ignores late results from old workers. A retry can reuse the same saved files. | Tests stop initialization, trigger its timeout, retry, and resolve the old worker late. |
| Broken GPU state | A lost graphics device could leave a broken engine labelled ready. | Fatal graphics errors terminate the engine and show recovery guidance while retaining its cache. | Simulated GPU failure verifies error state, termination, and retained files. |
| Task cancellation | Stopping during Python reference checks could proceed to a generation retry or AI review. | Task and evaluation operations have cancellation signals checked between each phase. | Tests stop during reference validation and frozen-file checks and verify no later generation or report. |
| Report accuracy | The real model claimed the test case passed while the isolated runner reported zero passing checks. | Report summaries now come from measured Python results. Robustness points are withheld until all provided checks pass. Model comments are labelled fallible style suggestions. | A regression test supplies the observed misleading response and verifies it cannot override failed checks or award robustness. |

## Completed verification

- Historical browser journeys covered encrypted account data, two-step recovery, session revocation, unsupported AI, reviewed hints, private progress, real five-minute expiry, frozen submissions, role protection, three-person simultaneous editing, reconnect, host/member permissions, and Python execution. Vault/key-rotation and team-chat checks were retired with those features.
- The isolated Python runner passed 52 of 52 checks, including all ten reviewed missions, blocked network, blocked WebSockets, inaccessible application storage, runtime and output limits, explicit stop, and clean recovery after termination.
- Six cryptography and model-download tests passed. Local D1 inspection found only encrypted personal fields and password verifiers in four synthetic account records.
- Eleven additional AI lifecycle/report tests passed, covering cancellation, stalled setup, retry, stale workers, room changes during inference, GPU loss, stopping between Python and AI phases, and misleading model prose. These tests use controlled device outcomes rather than redownloading the model.
- The former Qwen2.5-Coder 1.5B validation completed successfully. The current Qwen2.5-Coder 0.5B model requires fresh validation before release.
- Production source validation, Vite build, Cloudflare dry run, and the production dependency audit passed.

## Live release

Version `d5b9c3b0-d79e-4bf2-94fa-edd661199d05` is deployed at
https://codenest-pilot.mwaqarsaghir.workers.dev. Public page/API checks passed,
including HSTS on JSON and OAuth redirects, rejected cross-origin changes,
rejected unauthenticated account access, and retired guest endpoints. The app
and editor bundles match the tested files byte for byte. The user browser
reached the former encrypted-vault gate; no private recovery key was supplied. Full
collaboration tests used synthetic accounts against the local release.

The final six-journey run passed with no failures, retries or flaky results.
Local inference required no model downloads. The final report safeguard was
verified with the recorded misleading-model scenario after the real AI run.

## Rejected model output during this audit

One real generation run produced an incorrect expected value for the sum of
`[-1, 0, 1]`. Both allowed attempts failed reference validation, and CodeNest
refused to prepare or share the task. The result is retained in the ignored
`test-results/private-ai-rejected-task.json` evidence. A later bounded retry is
recorded separately. This is a model-quality limitation, not proof that all
model-generated tasks will be correct.

## Remaining product limits

- Local AI needs desktop Chrome or Edge with WebGPU `shader-f16`, about 945 MB of graphics memory plus browser overhead, about 420 MB of browser storage, and an initial 290 MB download. Unsupported devices retain all collaborative editing, isolated Python, missions, and reviewed hints.
- A page reload must load the cached model back into graphics memory. CodeNest now does this automatically for users who enabled the tutor, but device speed still controls how long it takes.
- The small local model can be slow and can produce imperfect tasks or comments. CodeNest validates generated reference solutions and labels reports as practice feedback.
- The verified pilot evidence covers Chrome on Windows. Firefox could not launch on this Windows installation.
- A room is limited to three active learners and one shared Python file. The public service is constrained to Cloudflare Free-plan quotas and has no paid overflow.
