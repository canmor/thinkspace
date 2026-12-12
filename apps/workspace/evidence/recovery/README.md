# Generation reliability and recovery · PX-01 / PX-06

**Historical scope.** These results and live screenshots cover the original compact prompt at 1f131bb. [Review corrections, exact adopted prompt and separate T13 evidence](review/README.md) describe the subsequent change. The controls below now run the updated code.

## Confirmed boundaries

PR [#6 review](https://github.com/canmor/thinkspace/pull/6#pullrequestreview-6309802219) covers cabcc9b, merged at 8016b55. The eight successful publications in the separate Canvas journey do not enter this sample. The [three earlier receipts](../product-experience-01/receipts/) show three different outcomes.

1. [First candidate](../product-experience-01/receipts/first-run.json) decoded completely in 18.566 s. Replaying it through the baseline Worker reproduces **Static expansion budget**. Its 53 declarations fit the 64-statement limit. To display two decimals it constructed ten successive conditional steps per alternative, from h512 to h1 and similarly for t and e. Each step references the last in both branches and its condition. The final expressions even retain unused quotients by multiplying them by zero. [Static inspection](../../../genui-lab/src/admission/open.ts) follows each reference and both branches, with a shared diagnostic for 1,500 visits or depth 32. Evaluation-time caching cannot reduce that work. The diagnostic alone does not identify which bound fired first.
2. [Retry](../product-experience-01/receipts/first-run-retry.json) of the same accepted input stopped at length after 26.693 s. All 2,048 completion tokens were reported as reasoning. There was no candidate to admit. The receipt cannot tell us what the model was thinking.
3. [New request](../product-experience-01/receipts/first-run-compact.json) succeeded in 4.636 s. It used a guarded divisor, numeric quotients and Sort. The trusted [Table](../../../genui-lab/src/catalog.tsx) already calls toFixed(2). Keeping unrounded scores also avoids sorting rounded ties. The earlier prompt dropped explicit formatting and changed history. The matched pilot below preserves the two-decimal requirement.

ADRs 0001–0004 established feasibility, admission, structured transport and separate domain scoring. ADR 0005 kept Chart and patching experimental. We varied only guidance. Provider errors (network, HTTP, refusal) yield no usable reply. Truncation is a provider stop before completion. Envelope errors precede Worker submission. Admission rejects unsupported programs. Evaluation or rendering can fail on initial state, migration, preview or interaction. Incorrect semantics can survive all these gates and require independent checks. The app does not claim to detect domain errors. Some initial Worker errors share generic diagnostics, so fine-grained evaluation attribution is best effort.

## Matched pilot

[Plan frozen at ef3c802](plan.md) · [all candidate inputs and outputs](raw/) · [oracle samples and historical replay](scores.json). Each pair used the same user messages, configuration and seed. Each call was fresh. Model alias gpt-6.2-sol, provider defaults, structured 2b1, OpenUI 1.2.0, catalog 1.1, policy 1.5.0, Node 26.7.0. No repairs, recovery calls or discarded samples.

| Arm | Generated UI | Admitted | Semantically correct | Correct and usable | Prompt | Completion | Reasoning included | Provider total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Baseline | 4/6 | 4/6 | 4/6 | 4/6 | 6,406 | 4,845 | 4,096 | 69.321 s |
| Compact | 6/6 | 6/6 | 6/6 | 6/6 | 6,784 | 2,423 | 412 | 33.863 s |

| Task and seed | Baseline provider / usable ms | Compact provider / usable ms |
| --- | ---: | ---: |
| B03 1701 | 28866 / truncated | 5146 / 5304 |
| B03 1702 | 26813 / truncated | 5478 / 5571 |
| T11 1701 | 3511 / 3587 | 3760 / 3851 |
| T11 1702 | 3139 / 3229 | 13058 / 13131 |
| T12 1701 | 3665 / 3738 | 3198 / 3290 |
| T12 1702 | 3327 / 3416 | 3223 / 3313 |

**Timing limitation.** Collection and Chromium scoring ran separately. Pilot usable time estimates add measured provider latency to offline page load and first render, excluding the later oracle audit. This differs from the planned continuous clock. The product journey below records continuous elapsed time including publication. Both failed calls exhausted the cap entirely on reported reasoning with empty partial content. No other failure category occurred in this sample.

Both delivered matrices matched the independent ranking at 16 states each, including zero, all three single-axis maxima, mixed values and ties. For example [50,0,100] ties Native Hybrid and Tauri. Coverage is sampled from 1,030,301 states. All four tray planners matched all 20 inputs and all four locker calculators matched all 16. The scorer drove actual controls, read Worker frames and compared rendered cells or metrics. Candidate text and units were also inspected for contradictions. No independent participant rated usability.

The two net wins meet the rollout threshold. **All gains were on B03.** The holdouts were already at ceiling. Added guidance costs 63 prompt tokens per request here. Compact T11 1702 added an unsolicited tray graphic and took over four times its paired baseline latency. Compact guidance does not guarantee shorter programs. Two seeds per task, possible caching and model alias drift preclude a reliability estimate or conclusions about text-only responses.

## Integrated journey

[SQLite readback and timings](live/journey.json) · [Admission](live/01-admission.png) · [Truncation](live/02-truncated.png) · [Draft](live/03-review.png) · [Recovered matrix](live/04-recovered.png) · [Retained revision](live/05-preserved.png) · [New revision](live/06-revision.png)

The first two attempts feed recorded PR #6 outputs into a fresh synthetic workspace for deterministic recovery coverage. Their historical provider usage is replay metadata. They demonstrate one request, two attempts, identical messages and configuration, no Artifact and protection of an unrelated draft. The revised draft retained the full request, added the suggested compact wording and an explicit label instruction, and survived restart. Its incremental effect cannot be separated from the system guidance or updated history.

The normal server then made **three new real calls**. The revised request delivered a matrix in 6.122 s from Send (6.793 s from the first replay click). Changing native weight to 80 matched the independent ranking. A requested slider rename violated the control contract. The entire previous Artifact compared equal after rejection. The script explicitly edited a new request to put the unit in a note instead, preserving the control contract. Revision 2 retained the state. The failed live refinement plus its one revised request took 12.872 s to visible recovery. Script timing excludes human deliberation.

| Real request | Provider ms | Prompt / completion / reasoning | Outcome |
| --- | ---: | ---: | --- |
| Revised matrix | 5207 | 1216 / 334 / 0 | Published |
| Rename control | 5470 | 2131 / 374 / 0 | Ambiguous control migration, native |
| Add unit note | 5803 | 2147 / 425 / 27 | Published |

## Reproduce

Follow [Workspace setup](../../README.md) first. From repository root, use fresh output paths. The first block is offline, apart from local loopback. The scorer requires the lab build and runs from the lab directory.

```sh
node --test apps/workspace/*.test.mjs
(cd apps/genui-lab && GENUI_PROVIDER_PREFLIGHT=openai npm test)
node apps/genui-lab/workspace/journey.mjs /tmp/px-canvas
node apps/genui-lab/workspace/recovery-journey.mjs /tmp/px-recovery
(cd apps/genui-lab && node workspace/score-recovery.mjs ../workspace/evidence/recovery/raw /tmp/px-scores.json)
```

The following commands incur provider usage. Use only authorized credentials in the ignored environment file. Reruns can differ. Inspect saved outcomes even if assertions fail.

```sh
node --env-file=.env apps/genui-lab/workspace/compare.mjs /tmp/px-raw
(cd apps/genui-lab && node workspace/score-recovery.mjs /tmp/px-raw /tmp/px-new-scores.json)
node --env-file=.env apps/genui-lab/workspace/recovery-journey.mjs /tmp/px-live --live
```

During development the Canvas test timed out submitting a refinement because the focused input shrank on blur. The open failure panel now keeps a stable editor height. The recovery runner also initially timed out selecting the native slider by accessible name. It now uses independent role mapping and control order. Accessible naming in the existing catalog remains a follow-up.
