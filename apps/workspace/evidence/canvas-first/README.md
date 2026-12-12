# Canvas-first acceptance

Verified on 2026-12-11 and rerun against PR #5 application code at `5da129d` on 2026-12-12 using Node 26.7.0, the pinned Playwright Chromium 159.0.8154.6 and isolated temporary SQLite databases. The latest JSON records the fresh browser run, including 12 accepted requests, 12 controlled asynchronous Provider calls and matching workspace data across server restart. The screenshots record the 2026-12-11 baseline.

[Exact Provider inputs, observations and identity readback](journey.json) · [Canvas capture](01-canvas-capture.png) · [Split and branch](02-canvas-fork.png) · [Refine](03-artifact-refinement.png) · [Narrow Canvas](04-narrow-canvas.png)

## Results

| ID | Evidence | Observed result |
| --- | --- | --- |
| AC-01 | Chromium with paused Worker and draft write | Selecting the Artifact kept Exploration as the input target. Send stayed disabled during capture and its draft write. A concurrent text edit kept the new attachment in the same draft. |
| AC-02 | Chromium and sent envelope | The saved capture stayed at a=60 as the live slider moved to 70. The Canvas displayed a source-change warning. |
| AC-03 | Chromium with paused Worker and sent envelopes | Send stayed disabled during the update. The next request captured 75, the earlier input still contained 60, and the live value advanced to 78. After a held acceptance response, the next request included the consumed capture only as historical evidence. |
| AC-04 | Chromium | Focus opened with the Canvas text and capture at 60. Focus changed the text and added a second capture at 70. Canvas showed the changed text and both captures when Focus closed. |
| AC-05 | Chromium and SQLite | The original Topic got the held reply while the user was editing the branch draft. The branch send control was disabled during the active request. |
| AC-06 | Chromium with delayed draft save and acceptance response | Clicking Send fixed the original text while its draft save was paused. Later typing before acceptance and before its response formed the next draft with no consumed attachment. That draft survived response publication. |
| AC-07 | Chromium and SQLite | Choosing another anchor offered Keep or Replace. Keep retained the draft and anchor, Replace selected the new anchor, and Cancel preserved the original messages, placements, saved Topic draft and requests. |
| AC-08 | Chromium and SQLite | Canceling a second ForkDraft left the existing branch targeted and retained its saved draft. |
| AC-09 | Chromium, sent envelope and SQLite | Shared history, original continuation and new branch appeared. Two concurrent attempts to accept the same fork committed one request and one branch. The branch input ended at the anchor, and the first prompt appeared only in the instruction slot. |
| AC-10 | SQLite with controlled Provider | A repeated anchor reused its cut. A distinct anchor subdivided the range. A branch of the existing branch used that branch's answer and preserved the root messages. |
| AC-11 | Chromium and sent envelope | A fork from a turn with no new attachment inherited a=60 from an earlier turn. It excluded later material captured at 75 and current live state. |
| AC-12 | Chromium, SQLite and migration fixture | Artifact origin IDs matched before and after splitting. Canonical messages, archived generations and captured references in the migrated fixture compared equal. |
| AC-13 | SQLite trigger | Injected failure in the accepting UPDATE left the exact prior row, including the draft. The Provider saw zero calls before successful acceptance. |
| AC-14 | SQLite with rejected Provider promise | The accepted branch and its user message survived failure. Retry added one attempt and reused the exact messages and Provider configuration. |
| AC-15 | Chromium HTTP fault injection and SQLite replay | Chromium dropped the first accept response after the server committed it. The browser replayed the same submission key and input and received the same request ID, with one Provider invocation. Service-level replay with different text was rejected. |
| AC-16 | SQLite stale and duplicate publication | A late finish from the old attempt had no effect while the retry was running. Duplicating the winning finish added no message or attempt. |
| AC-17 | Chromium with delayed writes | Actual slider drag, node drag and a held Provider reply persisted together. The final slider value was 100. A mutation observer recorded zero updates to the unrelated workspace toolbar during the slider gesture. |
| AC-18 | SQLite fault injection, held Fork acceptance response and Chromium restart | Typing before the first Fork acceptance response saved the later text on the child without the consumed attachment. A fresh explicit capture reached the next request. A result write failure was recoverable in the same process. Restart marked an unsaved result interrupted, and fully saved browser state and an unsubmitted ForkDraft matched across restart. |
| AC-19 | Temporary SQLite and Chromium UI with two controlled Provider cycles | A failed migration write preserved the original row and revision. In a separate UI run, opening the schema-1 fixture migrated it. Both replies were visible before and after restart. Legacy references kept their scope in both requests, and the new capture appeared as an attachment in the first and historical evidence in the second. No Provider call was repeated after restart. |
| AC-20 | Chromium | Writing, editing parameters, attaching, sending and creating a fork completed with Focus closed. The narrow viewport rendered the active composer after moving to its Topic. |
| AC-21 | Chromium Worker and SQLite write fault injection, plus GenUI regression | Worker and draft write failures left Send disabled. The previous draft and capture stayed intact, with zero additional Provider calls. Corrupt captures and over-budget context still failed admission. The restricted Worker blocked network fetches. |
| AC-22 | Chromium and SQLite | Selecting and attaching a second Artifact preserved the explicit Refine target. An invalid candidate left revision 1 intact. A concurrent slider edit produced conflict and preserved 82. A valid revision subsequently published as revision 2 with 82. |

The Topic validator also rejected an unowned cut anchor, overlapping or out-of-order ranges and missing placement. The workspace suite passed 10 tests. The GenUI suite passed 35 tests with `GENUI_PROVIDER_PREFLIGHT=openai`, including the production network-denial case.

The AC-06 navigation regression paused a Slider Worker during Refine, sent A, and typed B. Workspace selection and creation stayed disabled until acceptance. While the Provider ran, the browser switched to a second workspace, verified its document was unchanged, and reopened the source with B intact. The counts went from 11 requests and 11 calls to 12 of each. After an injected draft write failure, the report records the editable text and the saved draft before and after retry. The full workspace matched after restart, with both counts still at 12. See `workspaceNavigation`, `restart` and the accepted inputs in [the executed run](journey.json).

## Failure observations

- In the original PR #5 build, Chromium accepted a request with no attachment while Attach was paused. In a separate run, it accepted the previous weight of 100 while Update to current was waiting to capture 75. After the fix both attempts stayed blocked through the pending operation.
- At PR head `0971528`, a held draft save let the accept request read text entered after Send. Holding the accept response in a separate run copied the sent capture into the next draft. The updated journey checks both timing boundaries and reads back the accepted input and subsequent attachments for a Conversation and a Fork.
- At PR head `abe700b`, switching workspaces while a Refine submission awaited its Slider Worker left the follow-up outside the save queue. Returning to the source workspace restored the earlier text in place of the follow-up.
- The initial browser pass found that capture completed in the Worker without updating the draft attachment field. The current journey asserts the saved capture and rendered attachment before proceeding.
- After a drag, a React Flow card became hidden when its measured dimensions were discarded during selection changes. The Canvas now retains its measured dimensions. The journey reselects the card and resumes editing.
- In an intermediate run a second ForkDraft landed under an expanded branch and its header was intercepted. Default placements now look for a free neighboring slot. The journey selects and cancels the second ForkDraft with the other branch still targeted.
- Vite reported a large workspace bundle and the existing React Flow module directive warning. Both builds completed.

## Reproduction and limits

Use the [workspace commands](../../README.md#verification). To reproduce the production network-denial test, set `GENUI_PROVIDER_PREFLIGHT=openai` on the GenUI test command. That test attempts browser requests under restrictive CSP and needs no Provider credential.

The browser run used a synthetic Provider and fixture, with a Chromium desktop journey and narrow viewport inspection. Real Provider output, WebKit, independent reader observation and a Dogfooding Session remain unverified. Simultaneous editing of the same workspace from multiple tabs can produce optimistic revision conflicts. The host retains an unsaved result in memory until it publishes or the process ends. If the user edits the source during a workspace creation request, navigation can be rejected after the new workspace is already listed. The PR review tracks that case as a follow-up.
