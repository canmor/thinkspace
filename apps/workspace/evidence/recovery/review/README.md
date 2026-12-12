# PR #7 review checks

[Review at 1f131bb](https://github.com/canmor/thinkspace/pull/7#pullrequestreview-6309989278) · [Original pilot](../README.md) · [ADR 0008](../../../../../docs/architecture/adr/0008-generation-recovery.md)

## R7-01 · Response format

The [original compact system message](text/T13-1701-compact.json) and [adopted conditional message](text/T13-1701-conditional.json) are recorded in full at messages[0]. The Workspace test compares the actual prepared system message byte for byte with the latter. No history, seed, task, model, structured schema or token cap changed within pairs. The conditional wording was evaluated here on T13 only. The original interactive 4/6 vs 6/6 comparison and three live product calls used the earlier strategy. The two failure replays remain historical inputs.

[Plan](plan.md) · [Four fresh calls](text/). All four responses were one text block and one sentence. Each located the gutter between facing pages at the binding or spine. No UI, retries, failures or reported reasoning tokens. This small restraint check cannot establish general equivalence.

| Seed | Guidance | Prompt tokens | Completion tokens | Provider ms |
| --- | --- | ---: | ---: | ---: |
| 1701 | Original compact | 910 | 55 | 2825 |
| 1701 | Conditional | 936 | 52 | 1824 |
| 1702 | Conditional | 936 | 47 | 1570 |
| 1702 | Original compact | 910 | 55 | 1825 |

Deterministic cases cover truncated text, malformed envelopes, static expansion and explicit label changes. A conversation draft keeps its original requirements and requested format. An incompatible refinement copies the original exactly and leaves conflict resolution to the user. The earlier successful unit note was an explicit edit.

## R7-02 · Retry eligibility and attachment provenance

[Controlled readback](checks.json) · [Earlier failure in Focus](stale.png). The extended Canvas journey used 15 controlled calls. With an unchanged target, retry kept the same request, messages and configuration with a fresh attempt. After a state change, and separately after revision publication with the old state restored, direct HTTP run requests returned a conflict and no attempt ID. Both checks compared the entire saved document before and after, with zero additional calls. An occupied draft remained untouched. Node tests cover a first start and an interrupted request with drift. The existing in-flight change still conflicts at publication.

The earlier failed refinement had a second Artifact attached at 40. Its source moved to 67. After reopening the revised draft across a server restart, acceptance captured target state 82 and the provider envelope retained the exact attachment ID and content at 40. The separate conversation case retained one historical capture and zero fresh attachments.

## Scoring scope

The scorer now sets semantic success after the label and unit checks. It also compares the number of nonzero-radius SVG circles with the independent seedling count for the T11 candidate claiming one dot per cell. All 20 counts matched. This does not verify spatial layout, accessibility or human usability. Replaying the 12 archived pilot calls leaves the original delivery counts unchanged. The compact readback retains the new checks, with full historical observations in [scores.json](../scores.json).

Run the [offline commands](../README.md#reproduce) from the repository root. The following optional command spends four new provider calls. Use a fresh output directory.

```sh
node --env-file=.env apps/genui-lab/workspace/compare.mjs /tmp/px-text --text
```

## R7-02a · Slider-only changes

The new assertion on the 2c16985 build [failed in Focus](slider-before.txt). The target had persisted weight 79, yet Retry remained visible throughout the five-second assertion. Slider saves intentionally bypass the parent render, so the recovery panel had retained the result of its earlier comparison.

[Controlled readback](slider-checks.json) · [Canvas](r7-slider-canvas.png) · [Focus](r7-slider-focus.png) · [Concurrent change](r7-retry-conflict.png)

With the fix, both views showed Retry at 78, replaced it with the stale explanation after committing 79, and offered it again at 78. Only the slider changed between assertions. The restored document matched in full, including the draft and request attempts. The existing continuous drag check recorded zero unrelated toolbar mutations.

A separate HTTP writer saved the admitted 79 frame after Retry was offered. Clicking Retry surfaced the server's no-call explanation, removed Retry and refreshed the displayed weight to 79 without remounting Focus. The saved document matched the other writer's commit. These three checks added zero provider calls to the 15-call controlled Canvas journey. No live model calls were needed. Reproduce with the existing Canvas journey command.
