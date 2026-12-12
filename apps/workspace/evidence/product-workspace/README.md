# Product workspace · review packet

[PR #9 follow-up](review/README.md) records the accepted scope, three reproduced issues and subsequent verification. The original evidence below describes f12df12.

2026-12-12 · main at 550b7086 (merged PR #8). No later main changes observed at the final fetch. [Run locally](../../README.md) · [Decision and follow-up](../../../../docs/architecture/adr/0010-product-workspace.md) · [Short Chromium walkthrough at half speed](walkthrough.mp4)

The shell uses the existing local server, React Flow, SQLite, context compiler and restricted runtime. The walkthrough and screenshots use scripted synthetic input. The one live run is reported separately. The subsequent [re-review](review/README.md) closed the product and architecture findings for local use.

## V1 mapping and desktop comparison

The before set comes from the merged baseline. The after set uses the production entry point. Both used a 1440 × 960 Chromium window for the comparison sequence. Scroll positions and fits vary. Additional workshop images are 1366 × 820.

| Reference interaction | Baseline | Product implementation |
| --- | --- | --- |
| Start | [Empty workspace](before/empty.png) | [First question](after/start.png) or [named workspace](after/empty.png). Start creates a recoverable draft then submits it. The existing empty Exploration container remains in storage. |
| Single Topic | [First reply](before/single.png) | [Inline interactive answer](after/single.png). Messages, context, branching and writing all work without Focus. |
| Explore | [Promotion](before/exploration.png) | [Independent Artifact](after/exploration.png), [branch](after/branch.png) and [refinement](after/refinement.png). Shared segments retain canonical owners. Historical interactive blocks stay read-only. |
| Context and Focus | [Inspector](before/focus.png) | [Focus](after/focus.png), [compiled preview](after/inspector.png) and [changed values](after/values.png). One mounted editor for a focused object. The compact Canvas card stays visible. |
| Error and return | [Reopen](before/resume.png) | [Failed attempt and recovered draft](after/resume.png), [successful revision](after/recovered.png). Explicit acknowledgement through an activity or badge. |
| Mature | [Two-column layout](before/mature.png) | [32 objects](after/mature.png) and [search result](after/located.png). Pan, Fit View, manual expansion, overview and preview. New independent placements grow in two dimensions. No repositioning on load. |
| Compose | No combined action | [Review](after/review.png) and [reopened synthesis](after/reopen.png). Shift-click headings or use individual plus buttons, review fixed sources, then create an independent draft. |

The title bar and command strip keep native workspace, location, activity and draft pickers. The rail opens the workspace sidebar and search. Writing target stays in the strip. V1's minimap, prompt suggestions, help overlay, drag targets, inline mentions and groups are omitted. Fit View and search cover basic navigation. There are no presets, demo resets, fake generation, matrix-specific application rules, new editors or export features. Topic names can be edited. Workspace names are set at creation. The current UI uses English and retains precise labels such as Shared history and Context inspector.

## Validation

| Check | Observed result |
| --- | --- |
| [Workspace](workspace.txt) | 22/22. Includes missing credential guidance, historical overlap, empty, duplicate, missing and changed sources, failed evaluation, immutable acceptance, migration, byte budgets, restart and stale retry. |
| [GenUI](genui.txt) | 35/35 with provider preflight. Page and independent Worker network denial passed. Production Worker also rejected fetch in the Canvas journey. |
| [Canvas](canvas.json) | 15 controlled calls. Draft continuation, held saves, dropped receipt, fork cancel and split, placement, invalid revision, unchanged toolbar on slider writes, stale retry and same-origin restart passed. The existing runner opens the sidebar to reach creation. Its assertions remain in place. |
| [Recovery](recovery.json) | Archived expansion and truncation failures reproduced. Exact retry reused input. A revised request succeeded. |
| [Navigation](navigation.json) and [fidelity](fidelity.json) | Historical slices and single message selection, explicit replacement, compiled preview equality, held publication without viewport, target or keyboard-focus theft, closed-owner navigation and restored draft passed. Held writes invalidated the reviewed context and refinement baseline with zero calls. Only explicit reviewed resend proceeded. |
| [Workshop](controlled.json) | Four asynchronous calls. First question survived tab reload. A non-matrix slider and metric went through normal admission. Inline 50 survived promotion, 40 survived collapse and remount. Canceling a middle fork restored the original document. Branching retained the old continuation. Artifact picker, removal and manual collapse across reload passed. |
| Compose and restart | Selection and cancel left SQLite unchanged. An abort trigger rejected confirmation with three calls so far. The whole prior document, including the branch draft, matched. Explicit confirmation after removing the fault saved two references and a parentless destination without moving other cards. Live state moved to 80. Inspector, accepted envelope and provider context all retained 40. Server restart and browser reload on the same origin preserved the document with four calls total. |

**Bounded live check.** [Server receipt](live.json) from the integrated product during development. One isolated gpt-6.2-sol run used four requests with one attempt each. Ordinary text, slider plus metric, a branch from the first answer and a synthesis from the branch and promoted Artifact all succeeded. The final response reported 40 minutes and suggested a shared board while live state was 80. Reopen matched SQLite. Recorded provider times were 3842, 3580, 2341 and 1861 ms. No extra live calls after later presentation, placement and diagnostic edits. The final tree was rerun with controlled providers. This sample does not establish generation quality or reliability.

**Spatial check.** The comparison runner seeded 30 additional titled Topics alongside one conversation and one Artifact. At Fit View, 31 inactive objects entered overview. Pan changed the viewport. Three zoom steps revealed previews. Both shortcuts opened search. An Artifact matched a control label. Locating Design study 29 preserved the original editor, draft and exact database document. One final automated run took 29 ms from shortcut through mounted target, excluding camera settling. Empty synthetic Topics exercise discovery, not long histories or many concurrent Workers. Full-document saves, linear searches and repeated history scans remain scaling risks. Overview text at minimum zoom is too small for reading. Use Locate or search.

## Failures, limits and review questions

- The first narrow Fit View left a continuation [outside the viewport](narrow-failure.png). Extending minimum zoom to 12% restored access. [430 px rerun](after/04-narrow-canvas.png) passed the existing visibility check. This is a desktop-first experience.
- A new draft assertion initially matched two editors. It now identifies Exploration. An experimental Focus toggle also broke repeated opening after restore. Open Focus is idempotent again. Chromium and HTTP checks required permission beyond the filesystem sandbox for browser startup and loopback. Vite still reports a bundled client directive and a large application chunk.
- The landing draft depends on tab session storage until creation. UI choices depend on origin-local browser storage. Inner scroll offsets last only in the current workspace session. A lost save response can require reopening. The local service has no commercial authentication or multi-user coordination. The database contains plaintext. Tests never use the default user database.
- WebKit, independent readers, assistive technology, heavy graphs and sustained real work remain unverified. Review whether users can identify the writing target, understand shared prefixes, notice a failed request and predict the submitted values. Decide after that review whether spatial organization or task-based use should come next.

## Reproduction

Use Node 26.7.0 and the [locked setup](../../README.md#verification), including Chromium 159.0.8154.6. Run from repository root with fresh output directories. The comparison runner can also be copied beside the baseline journey scripts and run with a trailing `--baseline` against a separately built 550b7086 checkout.

```sh
review=$(mktemp -d /tmp/thinkspace-product.XXXXXX)
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
node --test apps/workspace/*.test.mjs
npm run build --prefix apps/genui-lab
GENUI_PROVIDER_PREFLIGHT=openai npm test --prefix apps/genui-lab
for runner in journey recovery-journey navigation-journey fidelity-journey comparison product-journey
do
  node "apps/genui-lab/workspace/$runner.mjs" "$review/$runner" || exit 1
done
```

Only the following optional command spends provider usage. It sends synthetic inputs and stops on failure. Keep private databases and raw outputs outside Git.

```sh
node --env-file=.env apps/genui-lab/workspace/product-journey.mjs "$review/live" --live
```
