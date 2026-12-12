# Thinkspace Product Experience Validation 01

The Canvas supported a complete Architecture Decision Exploration with the real model on the merged PR #5 baseline. The completed run published eight requests, preserved two distinct decision paths, combined explicit evidence across them and resumed after a backend restart. A separate run failed to publish its first generated matrix. Reopening the failure and retrying the exact accepted input produced a different failure. Sending a compact matrix prompt in that same workspace recovered the matrix. For product review, the strongest next priorities are matrix generation recovery and a context picker that lets people identify exactly what they are sending.

- Baseline commit `4039312e767f6b912b3473a003e0c451d4739259`, verified against GitHub `main` on 2026-12-12. The [PR #5 review](https://github.com/canmor/thinkspace/pull/5#pullrequestreview-6309674738) and its [Canvas acceptance record](../canvas-first/README.md) cover controlled behavior. Earlier [live evidence](../README.md) belongs to the pre-Canvas walking skeleton.
- [Product vision](../../../../docs/product/vision.md), [decision log](../../../../docs/architecture/decisions.md), [ADR 0006](../../../../docs/architecture/adr/0006-integrated-walking-skeleton.md) and [ADR 0007](../../../../docs/architecture/adr/0007-canvas-topic-and-request-acceptance.md) define the review baseline. Topic segmentation, canonical identities, accepted input and trusted GenUI admission remain as implemented. The broader product hypotheses and architecture proposals retain their existing status.
- Evidence comes from headless Chromium, scripted interaction through the product UI and independent comparison against the B03 benchmark. The validation used fictional product data and had no independent human participant. It establishes one working path and specific friction points. It cannot estimate usability or model reliability across users, devices or sampled runs.

[41-second screen recording](media/journey.mp4) · [Executed browser observations](receipts/journey.json) · [Sanitized request and response receipts](receipts/requests.json) · [Deterministic controls](controls.md)

## Reproduce

Run from the repository root with Node 26.7.0, npm 12.2.3 and the locked dependencies. Supply an authorized credential for `gpt-6.2-sol` via the trusted server environment. The command below assumes `OPENAI_API_KEY` or `OPENAI_TOKEN` is already set. Use Node's `--env-file` option with an ignored credential file if needed.

```sh
npm ci --prefix apps/genui-lab
(cd apps/genui-lab && npx --no-install playwright install chromium)
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
review_dir=$(mktemp -d /tmp/thinkspace-product-review.XXXXXX)
THINKSPACE_RECORD=1 node apps/genui-lab/workspace/product-experience-01.mjs "$review_dir/journey"
```

The [runner](../../../genui-lab/workspace/product-experience-01.mjs) starts the stock backend on an ephemeral loopback port and creates a private, isolated SQLite database. It clicks and edits the built UI in Chromium 159.0.8154.6. Read-only SQLite queries check accepted payloads, state and publication. Its prompts specify the [B03 benchmark](../../../../docs/spikes/genui-lab/benchmark.md). A rerun sends real requests and can produce different answers. It records failures and may stop when a later step needs a missing result. Set `THINKSPACE_RECORD=1` for the optional Playwright WebM. The linked MP4 is the same 40.8-second recording re-encoded without cuts, audio or overlays. Allow loopback and provider access in the execution environment.

The runner keeps its temporary SQLite directory for local inspection. Review any rerun's receipts and media before sharing. The checked-in receipts use only the new fictional workspace. They include the ordered user-content messages, a SHA-256 digest of the system message built from repository sources, model configuration, response content available to the app, usage and the request/attempt IDs needed for attribution. The actual adapter does not preserve the outer HTTP response or partial output after a length cutoff. Credentials, headers and SQLite files are absent from this review.

## Executed journey

| Step | Result | Evidence or action needed |
| --- | --- | --- |
| Explore in a Conversation Topic | The model compared Native Hybrid, Tauri and Electron with a trade-off and validation action for each. | Completed request 1. |
| Generate a decision matrix | The completed run admitted a real interactive matrix with three sliders and visible scores 8.05, 7.60 and 6.90 at 40/25/35. An earlier run rejected the same prompt's first candidate. | Completed request 2, [inline matrix](media/02-inline-matrix.png) and the [first failure](#provider-and-admission). |
| Adjust on Canvas | Native experience went from 40 to 60 in the inline matrix. Native Hybrid rose from 8.05 to 8.21. Promotion exposed an Artifact card at 60. | SQLite projection matches the independent formula at both inputs. |
| Open and close Focus | With the Artifact selected and the composer still writing to Exploration, Focus opened at 60. An edit to 70 returned to Canvas. The Topic draft survived. | [Independent Focus](media/03-independent-focus.png) |
| Capture Artifact state | Captured revision 1 at 70/25/35, moved the live matrix to 80/25/35, and sent the earlier capture. The accepted payload held 70 and the answer correctly cited revision 1 and Native Hybrid at 8.27. A separately typed continuation draft survived publication. | [Fixed capture and changed live source](media/04-fixed-capture.png) · [Pending request and next draft](media/05-waiting-and-draft.png) |
| Fork an intermediate answer | Branched from the matrix answer after a later capture-readback answer existed. The first accepted fork split the graph into Shared history, original Continuation and child. Its input stopped at the matrix answer and excluded the later capture. Artifact origin was unchanged. | [Segmented Topics](media/07-segmented-branches.png) |
| Continue both branches | The child tried delivery-only and returned Electron 10.00. The original tried native-only and returned Native Hybrid 9.00. The reply published to the original while the child draft was active. | Completed requests 4–5. Use the original Continuation card to view its reply. |
| Compose different sources | On the child, the Context inspector attached the original branch's final assistant message and the Artifact attached a fresh 80/25/35 capture. The accepted input carried two explicit attachment scopes and the child's own history. The reply separated Native Hybrid 8.32 from the capture, Native Hybrid 9.00 from the original message, and Electron 10.00 from branch history. | Completed request 6. [Two-source draft on Canvas](media/08-two-context-sources.png). The script identified the original message by stored ID because several rendered labels were identical. In the UI, match it to its position in the source chronology. |
| Refine the Artifact | The model changed the title, kept the three exact slider contracts and retained active values 80/25/35. Revision 2 published against the same Artifact, with revision 1 in its history. The ranking remained 8.32, 7.43 and 6.64. | Completed request 7. [Revision 2](media/09-refinement.png) |
| Restore and continue | The backend child process stopped and restarted against the same database. Browser reload reopened the same workspace, selected the original Topic and left Focus closed. The SQLite revision and document matched exactly before another send. Selecting the child recovered its saved draft, and it generated the correct handoff. | Completed request 8. [Recovered child draft](media/10-restored-draft.png) · [Original checkpoint in reopened copy](media/13-reopened-original-checkpoint.png) · [Continued child in reopened copy](media/12-reopened-branch-checkpoint.png) |

For a manual pass, use the runner's eight prompts in order. Click the Topic header to select it, then the composer to change the writing target. Use **Fit View** after branching, select the original **Continuation** to resume it, and select **Branch of Exploration** after reopening the workspace. Scroll inside the message region to reach the latest answer or open Focus to read it. To attach the original checkpoint, open the child's **Context inspector**, choose the last assistant snapshot under Exploration, then select the Artifact and press **Attach to current request** while the toolbar still says **Writing to Branch of Exploration**. The successful compiled receipt identifies the precise assistant message and the fixed Artifact capture.

The recording shows the fixed/live divergence around 00:14, ForkDraft and Topic split around 00:17–00:21, context selection and send around 00:24, refinement around 00:35, and reopening the child draft around 00:36. Static screenshots show these states at the original 1440×960 viewport. The two checkpoint close-ups were taken in Focus after reopening a copy of the successful workspace.

## Provider and admission

The trusted backend sent `gpt-6.2-sol` structured 2b1 requests at a 2,048-token completion limit and seed 1701. All completed-run requests used the same adapter, local admission path and publication flow. Provider durations below come from its adapter. The browser's separate `accept`, `run`, `result` and `finish` receipts are in [the journey record](receipts/journey.json).

| Completed request | Provider ms | Admission and publication |
| --- | ---: | --- |
| Explore alternatives | 4,847 | Text envelope accepted and published |
| Generate matrix | 6,807 | UI admitted and published at revision 1 |
| Read captured matrix | 2,624 | Text published with the correct captured state |
| Open delivery-only fork | 2,907 | Text published to the new Conversation |
| Continue original with native-only | 2,807 | Text published to the original Conversation |
| Compose both branches and a capture | 3,330 | Text published with three correct source attributions |
| Refine matrix title | 5,571 | Revised UI admitted and published at revision 2 |
| Continue after restore | 3,985 | Text published with earlier decision evidence |

The [first run](receipts/first-run.json) published the exploration response in 5,836 ms. The matrix provider returned a complete envelope in 18,566 ms. Its source implemented rounding via repeated expanded conditionals. The restricted Worker returned `Static expansion budget`. The request stayed failed with no Artifact. [Expanded failure and retry control](media/00-matrix-rejected.png) · [First browser pass](receipts/first-run-browser.json)

The [exact retry](receipts/first-run-retry.json) retained the request, user message and accepted input and created another attempt. In 26,693 ms the provider ended with `length` and reported 2,048 completion tokens. The adapter exposed no complete candidate to admit. The independently started workspace received a simpler generated program from the same original prompt. In the failed workspace, a [new compact prompt](receipts/first-run-compact.json) asked for numeric quotients and relied on the Table for display formatting. The provider took 4,636 ms, the candidate passed admission, and the rendered scores were 8.05, 7.60 and 6.90. See the runner’s `compactMatrix` prompt and the [successful recovery in Focus](media/01-compact-recovery.png). These outcomes are too few to estimate a failure rate.

| Boundary | Finding |
| --- | --- |
| Provider generation | The original request's retry stopped at the provider's completion limit. |
| Specification admission | The preceding complete matrix candidate exceeded the existing static expansion budget. The rejection took effect before publication. |
| Domain and semantics | The generated matrix matched the independent scorer at 40/25/35, 60/25/35 and 80/25/35. The inspected replies correctly used their stated weights and sources. A reopened SQLite copy also confirmed the generated revision 2 produces [an empty ranking at all zero](media/14-reopened-all-zero.png) and [Electron 10.00, Tauri 8.00, Native Hybrid 7.00 at 0/0/100](media/15-reopened-delivery-only.png). |
| UI presentation | The admitted matrix displayed the independent scores to two decimals. The message picker presented raw envelope prefixes in place of useful assistant excerpts. |
| Interaction design | Recovery, cross-Topic activity and resuming a saved child draft required discovering controls or revisiting the owning Topic. |

## Product Experience Findings

Selection, writing and Focus could operate independently without destroying a draft or redirecting a capture. The toolbar displayed the writing target while the Artifact header showed its selection. This worked once the evaluator knew to focus the intended composer before attaching. The immutable capture behavior was particularly clear when both the active card at 80 and the attachment at 70 could be seen together. The stale-source label helped distinguish them, although the attachment displayed raw state keys.

The split made history and the branch relationship visible when fit to view. The two original cards share the same title, so their small kind labels carry most of the navigation meaning. Fit View revealed the graph and reduced text size. Reading the latest answer required scrolling within a card or opening Focus. The successful transfer through the split and restart confirms continuity of stored work. The reset on reopening still made the evaluator locate that work again.

To reproduce the supplemental [readback](receipts/readback.json), close the server after the successful run, copy the SQLite database, and open the copy with the stock server without provider credentials. Open the promoted revision 2 Artifact. Set all three sliders to zero, then set delivery to 100 and compare the ranking above. Reset weights to 80/25/35. No Send or Regenerate action is needed. The readback matched the entire workspace document after restoring these values.

The accepted contexts agreed with the intended history cutoffs, scopes and origin IDs. The new branch excluded the original's later capture until relevant evidence was explicitly attached. The picker labels and nested JSON made that correctness difficult to verify before sending. This matters for a tool whose primary job is composing evidence across paths.

## Severity-ranked issues

Severity orders the impact on this journey. P1 blocks its core workflow for the affected attempt. P2 materially impairs verification, recovery or navigation. P3 adds friction with a straightforward recovery path.

| ID | Severity and classification | Reproduction and observed effect |
| --- | --- | --- |
| PX-01 | P1 · generation/admission integration | In a new Topic, send the exploration and original matrix prompts. In the first run, the complete candidate hit the static expansion budget. Expand **Request failed** and retry; that run then hit the provider length limit. The first request and retry produced no Artifact. A new request with the compact prompt published one under the same gate. |
| PX-02 | P2 · confirmed UI presentation defect | After the original has several assistant replies, open the child's **Context inspector** and expand **Attach a conversation or message**. Several original assistant choices display the identical JSON prefix. Their content and role are unavailable from the label. Use source order or inspect IDs to choose the intended answer. The live run and separate reopened copy both recorded four identical labels. See `pickerOptions` in [the browser record](receipts/journey.json) and the [readback](receipts/readback.json). |
| PX-03 | P2 · observed interaction gap | Send from the original Continuation. While it runs, select the child and type in its composer. The child showed a generic one-request hint; neither mounted card showed the owner's waiting row from that view. The original got the response and the child draft stayed put. Inspect the original to find the result. |
| PX-04 | P2 · observed resume friction | Save a draft on the child while the graph is split, restart the backend and reload the workspace. The app selects the original Topic and closes Focus. Use **Fit View** and reopen the child to recover the exact draft. The data persisted. |
| PX-05 | P3 · observed Canvas readability | After several turns, send from a Topic whose message region is scrolled near the start. New turns are appended in the inner message region and may be below its viewport. A four-card Fit View also makes kind labels and body copy small. Scroll inside the Topic or use Focus. |
| PX-06 | P3 · observed failure recovery discoverability | With a failed request, look for its explanation and retry. Both are inside the collapsed **Request failed** disclosure. Open it to see the diagnostic and **Retry original request**. The first pass stopped looking for the hidden action; a second inspection reached the retry action and recorded the provider length cutoff. |

The PR #5 workspace-creation race and multi-tab revision conflicts are carried forward from the earlier review. This validation did not exercise either one. It also did not rerun WebKit or deliberately interrupt a live call. The [regression controls](controls.md) exercise interruption and publication recovery with controlled timing.

## Proposed improvements and next iteration

1. **Matrix recovery and regression evidence.** Improve the way the existing generation instruction steers compact scoring within current budgets. Distinguish a rejected specification from a truncated provider response in request feedback. Use a small repeated real-provider sample and the B03 oracle as review evidence. Keep the existing trusted gate and resource limits.
2. **Context picker and preflight.** Show rendered message excerpts, role, source Topic and position in the conversation. Show what the draft will send, including whether inherited history is included, the capture revision and the values. Verify attachment identity and scope against the submitted envelope.
3. **Background replies and resume.** Add enough status to identify which Topic is waiting or has a reply. Offer a path back to the last active draft or mark cards that have drafts. Preserve separate selection, input target and Focus semantics when evaluating the design.

Have product and architecture review the evidence before changing behavior. The draft PR contains validation material and a reproducible runner. No runtime code, domain semantics or admission policy changed.
