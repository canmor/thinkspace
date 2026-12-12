# PR #9 · Interaction and creation recovery

[Review of f12df12](https://github.com/canmor/thinkspace/pull/9#pullrequestreview-6313136574) accepted the product direction, scope and composition architecture. [ADR 0010](../../../../../docs/architecture/adr/0010-product-workspace.md) records the accepted corrections. [Re-review of fdae1ed](https://github.com/canmor/thinkspace/pull/9#pullrequestreview-6313330523) closed all three findings on 2026-12-12 for local single-user use. The reviewer inspected source and recorded evidence without independently running the suites.

[Six original failures](before.json) · [Eleven final checks](after.json) · [Browser runner](../../../../genui-lab/workspace/review-journey.mjs)

## R9-01 · Pending input

On the reviewed build the first scripted Locate left the slider focused. Explicitly focusing the picker reproduced [the failure](before-worker.png) on both inline and promoted surfaces. With a held Worker change to 68, navigation left 40 in SQLite. Holding the first save at 61 and queuing 76 left 61.

On the corrected build both 68s and the buffered 76 persisted and reopened. The independent Topic draft survived. A separate workspace switch retained 77 and left the destination document unchanged. Zooming out of automatic detail retained 73. Rejecting a save of 81 restored the previous committed 55, displayed an error and blocked the dependent capture. No new attachment appeared.

## R9-02 · Focus and preview

[Before](before-preview.png) the database had 80 while Canvas showed input 40 and output 80. [After](preview.png) Focus alone changed the input to 80. The visible preview showed 80 and the derived 40 with revision 1, unchanged fixed attachment at 40 and zero toolbar mutations. No intermediate navigation or typing refreshed the preview.

## R9-03 · Creation receipts

On the reviewed build a dropped successful response left the landing screen despite a saved workspace, or kept the Compose dialog open despite a saved third conversation. The corrected checks cover four outcomes.

- Abort before the create reaches SQLite. No workspace or provider call appears. Explicit retry sends the same ID and input and creates one workspace.
- Drop the response after a successful create. Readback restores one draft. No inference until explicit Send, then one request.
- Drop the successful create and block the verification read. Escape leaves recovery active. Reload in the same tab, restore connectivity and check again. One write and one explicitly sent request.
- Drop the successful Compose update and block readback. [Uncertain outcome](unknown.png) offers read-only verification. After checking, the original two conversations and existing draft match. One update created one independent discussion with two captures. No provider call during Compose.

Each final case records one controlled provider call in total. In interaction and Compose cases that call supplies the initial interactive fixture. The workshop runner still injects an actual SQLite abort and retries after verifying an unchanged document. Unknown receipts and confirmed rejection have separate tests. Recovery assumes a trusted local server. A lost session marker, another tab or loss of the local database can require manual inspection.

## Reproduction and scope

Run the [original build and regression commands](../README.md#reproduction) from the repository root. Add the following command with a fresh output path.

```sh
node apps/genui-lab/workspace/review-journey.mjs "$review/pr9"
```

Node 26.7.0 and Chromium 159.0.8154.6. [Workspace 22/22](workspace.txt), [GenUI 35/35](genui.txt) including network denial, Canvas 15 controlled calls including the original toolbar assertion, archived recovery, navigation, fidelity, 32-object comparison and four-call controlled workshop passed. Browser and loopback access were enabled. Vite retained the existing directive and chunk warnings. No changed schema, dependency, catalog, runtime policy or live calls.

[Exact synthetic excerpt](live-excerpt.json) was read from the prior isolated live SQLite file. The four request IDs matched [the original receipt](../live.json). The last provider input's serialized context matched the accepted envelope. Its Artifact state matched the recorded 40. The excerpt uses the last instruction and the first text block of the assistant message replying to that request's user message. This verifies the earlier observation only. Independent usability, connected large graphs and WebKit remain open.
