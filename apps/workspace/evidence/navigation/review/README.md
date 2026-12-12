# PR #8 · Context fidelity corrections

[Review of 0eafb57](https://github.com/canmor/thinkspace/pull/8#pullrequestreview-6310396290) · [Controlled results](after.json) · [Browser runner](../../../../genui-lab/workspace/fidelity-journey.mjs)

## R8-01 · AC-04 and AC-08

On the reviewed build the [first historical preview](before-path.json) included six extra messages. The controlled fixture creates a ten-message conversation, branches after answers at positions 4 and 8, and also splits the first child. A six-message legacy capture predates Topic segmentation. The browser selects each card by its visible location and confirms its preview.

| Source | Preview and saved range | Duplicates | Additional provider messages |
| --- | --- | ---: | ---: |
| First shared prefix into its child | Original 1–4 | 4 | 0 |
| Second closed segment into a separate conversation | Original 1–8 | 0 | 8 |
| Writable continuation | Original 1–10 | 0 | 10 |
| Child's closed segment | Original 1–4 and child 1–2 | 0 | 6 |

Pass. The runner compares decoded preview bodies with independently sliced fixture messages, saved and accepted references with canonical IDs and owners, and the entire inspector envelope with the accepted input and actual controlled provider messages. The original conversation and legacy snapshot remain identical. The first case retains an empty attachment entry and four explicit exclusions. No suffix enters that request.

## R8-02 · AC-07 and AC-20

Before correction, [removing a persistent reference](before-persistent.json) silently dropped the reviewed entry and [moving a native weight](before-slider.json) replaced the reviewed baseline of 40 with 80. Each spent one controlled call.

Pass. Hold the save, click Send or Regenerate while the original inspector is visible, then release. The server receives the original expectations. Both mismatches preserve the saved draft, create zero requests and make zero provider calls. Review the updated values, close the inspector and explicitly send. Each succeeds once. The first envelope excludes the removed reference. The second instruction contains the original specification and the accepted state at 80. The runner checks both provider messages and the stored inputs. The separate navigation journey checks unchanged compiled input after moving between objects.

The Canvas regression previously expected a paused slider changing to 83 to submit automatically after release. That assertion timed out after the fix. The updated journey keeps the pending Worker and workspace-switch checks, verifies rejection and survival of text entered after the click, then resubmits explicitly at 83. It still requires exactly one accepted provider call for that submission and no unrelated toolbar mutations during continuous slider edits.

## Reproduction and scope

Use the [existing setup and verification commands](../README.md#reproduce) with the corrected workspace build. Add the following command using a fresh output folder.

```sh
node apps/genui-lab/workspace/fidelity-journey.mjs "$review/fidelity"
```

The test uses temporary synthetic data in the output folder. A separate run with a trailing `persistent` skips the path cases, and `slider` isolates the slider case. The before records came from the reviewed build with the relevant assertions during test development. The first slider selector needed a whitespace correction before measuring the mismatch.

Node 26.7.0 and Chromium 159.0.8154.6. Workspace 18/18, Canvas 15 controlled calls, navigation and archived recovery replay passed. The latter reproduced static expansion and length failures followed by successful recovery. No new generation experiments or live calls. The earlier media and independent-validation limitations still apply. Re-review pending.
