# Product Experience Validation 01 · Context and navigation follow-up

**Review update.** [R8-01 and R8-02 corrections](review/README.md) supersede the initial AC-04/07/08/20 evidence for historical endpoints and pending writes. The initial pass below covered the writable tail and a stable submission.

Scripted Chromium review of Architecture Decision Exploration with fictional inputs. No independent participant. [Interaction rationale and decision status](../../../../docs/architecture/adr/0009-context-navigation.md) · [11-second recording](journey.mp4) · [Controlled observations](observations.json) · [One live continuation](live.json)

## Before and after

| Finding | Earlier evidence from PR #6 | Observed in this follow-up |
| --- | --- | --- |
| PX-02 | [Two sources](../product-experience-01/media/08-two-context-sources.png) and [identical picker prefixes](../product-experience-01/receipts/journey.json) | [One identified answer](02-message.png), [compiled preview](03-inspector.png) and [captured 40 versus live 80](03-values.png) |
| PX-03 | [Waiting on a request](../product-experience-01/media/05-waiting-and-draft.png) | [Writing elsewhere](04-waiting.png), [new result](05-reply.png), [jump to owner](05-result.png) |
| PX-04 | [Previously located by hand](../product-experience-01/media/10-restored-draft.png) | [Branch, draft and viewport restored](07-resume.png) |
| PX-05 | [Fit View after split](../product-experience-01/media/07-segmented-branches.png) | Locate and Activity center a single card. [Full path from the continuation](01-full-path.png) includes the shared prefix. |

## Reproduce

Use Node 26.7.0, the locked install, Chromium and both builds from the [workspace instructions](../../README.md#verification). Run from the repository root with fresh output paths. Allow loopback and Chromium. These checks use no live generation.

```sh
review=$(mktemp -d /tmp/thinkspace-navigation.XXXXXX)
node --test apps/workspace/*.test.mjs
GENUI_PROVIDER_PREFLIGHT=openai npm test --prefix apps/genui-lab
node apps/genui-lab/workspace/journey.mjs "$review/canvas"
node apps/genui-lab/workspace/recovery-journey.mjs "$review/recovery"
node apps/genui-lab/workspace/navigation-journey.mjs "$review/navigation"
```

The [new runner](../../../genui-lab/workspace/navigation-journey.mjs) writes a private test database, screenshots, Playwright WebM and observations. The checked-in MP4 is a direct H.264 transcode. Only the following optional command spends provider usage. It uses controlled setup and switches the stock server to the configured provider for a single text turn after restart.

```sh
node --env-file=.env apps/genui-lab/workspace/navigation-journey.mjs "$review/live" --live
```

## Executed steps and acceptance

| Checks | Result and actions |
| --- | --- |
| AC-01–02 | Pass. Explore alternatives, create and promote the B03 matrix, repeat delivery questions, then request the native checkpoint. The picker distinguished five original answers including mixed, UI-only and identical text at positions 6 and 8. |
| AC-03–04 | Pass. Branch from the second answer, send the branch question and type in the child. Locate the continuation. Preview and cancel both path and message with unchanged document. Attach the ten-message path, observe four inherited duplicates, then remove it. Choose the Assistant NATIVE-CHECKPOINT by its visible label, confirm the destination and attach the Artifact. No stored ID selected a picker option. |
| AC-05–08 | Pass. Raise native weight from 40 to 80. Inspect inherited and current history, explicit sources and the revision 1 capture. Change selection and return before sending. The runner compares the entire preview with both the accepted envelope and the provider's second message. It checks the canonical answer and frozen state independently. Later inspection shows historical evidence. The Canvas and transaction suites exercise earlier captures across splitting, explicit replacement and rejection of a stale fork preview. |
| AC-09–12 | Pass. Hold result delivery on the original, locate the child and type. Release while its textarea has keyboard focus. Check the same viewport transform, closed Focus and keyboard focus. Choose the result through Activity, verify acknowledgement and jump to an older result now in Shared history. The child draft survives. Inject a separate provider failure and verify the activity entry. |
| AC-13–15 | Pass. Return via Writing to, restart the server on the same port and reload. The draft, viewport transform and entire semantic document match. Continue the branch. The Canvas suite also reopens the refinement in Focus and the original ForkDraft with its attachment and no new call. Inject missing view targets and invalid zoom, reload at Exploration and recover the child through Resume draft without changing the document. |
| AC-16–18 | Pass. The runner distinguishes Shared history, Continuation and Branch. It scrolls to the top, receives an answer there, verifies the position and clicks Latest. The controlled follow-up needs neither Focus nor Fit View. |
| AC-19–20 | Pass. Workspace 18/18, GenUI 35/35 including network denial, existing Canvas journey 15 controlled calls including slider mutation and stale retry assertions. Recovery replay retained static expansion and length failures followed by successful publication. View-only changes preserved the document and preview-to-provider equality. |

## Product Experience Findings and limits

The original picker workaround is unnecessary on the tested path. The full path contains more than the visible continuation, and the omission list explains what survives deduplication. A background result can be opened and the editor recovered with two toolbar actions. Acknowledgement is intentionally conservative. Older unvisited answers can keep a badge visible after the latest one is opened. Long titles can truncate in closed toolbar controls. Check these choices with readers.

The live continuation returned native weight 40 and Native Hybrid 8.05 despite live weight 80. This check ran before the final Locate shortcut and additional controlled assertions. That pass used Fit View to find offscreen cards. The final controlled recording uses Locate. The earlier eight-call live journey was updated for the new picker and branch label but was not repeated. No generation reliability inference follows from this sample.

Development failures included ambiguous old test selectors matching live and captured values, eager rendering of earlier submitted messages inside later answers, and trying to type into a collapsed card. The selectors now distinguish captured values, submitted history mounts on disclosure and the journey explicitly locates the card. Initial sandbox loopback denial required running browser and HTTP checks with loopback permission. Vite retained the existing React Flow directive warning. No SQLite files, credentials or private conversations are included. Browser-local resume depends on origin and storage availability. WebKit, multi-tab coordination, large-graph performance and independent usability remain unverified.
