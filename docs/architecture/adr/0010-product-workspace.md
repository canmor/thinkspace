# ADR 0010 · Product workspace and explicit multi-source drafts

**Accepted on 2026-12-12 for the local, single-user Personal-use MVP 01 Product Workspace.** The [initial review](https://github.com/canmor/thinkspace/pull/9#pullrequestreview-6313136574) accepted the product direction, scope and composition architecture. [Re-review of fdae1ed](https://github.com/canmor/thinkspace/pull/9#pullrequestreview-6313330523) closed R9-01, R9-02 and R9-03 and accepted this decision with its documented limitations. ADRs 0006–0009 retain their existing dispositions. The reviewed starting point is 550b7086. No schema, model, dependency, compiler, catalog, admission or permission change.

## Why

A user needs to ask a question before organizing a graph and to compare separate lines of thought without changing either history. The supplied v1 prototype guides visual hierarchy and interaction. Its example inference, checkpoint replacement and ownership model do not govern stored data.

## First send

Before a workspace exists, keep the first question in tab session storage when available. The create operation can initialize the existing Exploration draft in the SQLite insert. After a normal receipt the client submits that exact saved draft once in response to Start thinking. Explicit Create workspace leaves any first question editable. Creation and acceptance are distinct. A crash or rejection between them can leave a workspace and draft but cannot manufacture a user message. The existing empty conversation and placement remain the schema-2 container. The empty surface counts zero Topics until acceptance or an explicit additional Topic. Existing workspaces require no rewrite.

## Compose

Selection for composition is a transient ordered set of placed Topic segments and promoted Artifacts. Two distinct cards are required. Empty paths, duplicate card IDs, missing sources, ForkDrafts and failed evaluations cannot produce a review. A closed segment uses the canonical path through its endpoint. Different segments can share an owner. Keep both captures and let compiler v2 report overlapping messages. Review waits for outstanding interactions and evaluates the stored Artifact state through the same restricted client as attachment capture.

Confirmation rechecks workspace, path, revision, source and values on the queued private copy. A changed source requires a new review. An unrelated edit is preserved. A single optimistic SQLite save adds a parentless conversation, segment, placement and revisioned draft with ordered copies. Cancel drops the review. A rejected save retains it for retry. An ambiguous acknowledgement requires readback before another creation action. Never auto-submit. Later edits leave captures fixed. Replacement of a historical prefix with a longer path requires a new full-path preview and explicit confirmation.

Acceptance remains the trusted boundary. Only Send compiles for submission, compares reviewed context and any refinement baseline, revalidates Artifact snapshots server-side and consumes the draft. Existing byte limits can reject a large composed draft. No recursive traversal, merge, reparenting or separate context object.

## View lifetime

The optional boolean policy map extends the existing workspace-specific thinkspace.view.1 browser record. Filter unknown placements and nonboolean values on read. Missing entries use automatic detail. Below 55% inactive cards show identity and status. Above it they show decoded excerpts or a bounded summary of validated projection fields. At 115% and above, small graphs up to four cards can show all details. Selection, writing and pending branches ordinarily stay expanded. Explicit collapse survives reload. Locate or Resume reveals the target. Focus owns the mounted body while bound. Reading offsets are in memory per view. No automatic acknowledgement.

New unanchored placements fill unused grid slots in expanding rectangles. Anchored additions prefer nearby space. Earlier placements stay in place except the existing fork split rules. Branches connect to the first segment of the child. Captured links derive from draft or accepted attachments and canonical endpoints. Visibility never changes the compiler. Browser state, including viewport at 12–200%, is local to the origin. Clearing it loses presentation choices. Multi-tab editing still uses optimistic conflicts.

## Accepted PR #9 corrections

**Interaction lifetime.** Each live Artifact has one pending task covering Worker evaluation, buffered changes and writes. Its owner is the promoted card or the inline working copy's writable Topic. The owner stays mounted during automatic detail changes. Focus waits for the outgoing and incoming surfaces. Workspace navigation waits outside the write queue so pending frames can commit. A failed task reports the error and rejects dependent capture or submission. A remount reads the last committed state for the same revision. Worker deadlines and permissions are unchanged.

**Preview.** A compact Artifact subscribes to its committed revision and validated projection as a string. The same string across unrelated document copies does not trigger a render. This subscription never changes fixed captures or forces a workspace render.

**Creation receipts.** The client allocates a workspace UUID before INSERT. A Compose review allocates a stable destination and draft revision before confirmation. The existing primary key and conditional document update remain the write guards. A server rejection leaves the input available. For an ambiguous response, read by workspace and destination ID. If found, resume the durable record without automatic inference. If absent, the user may retry. If verification fails, keep the action pending and offer only another read. A tab-session marker stores identifiers during the write for same-tab reload recovery. Clearing storage loses that protection across reload. Unconfirmed source selection remains transient. This is bounded to creation, with no generic transaction log or new SQLite fields.

[Before and after evidence](../../../apps/workspace/evidence/product-workspace/review/README.md)

## Next evaluation

[Mapping, validation and remaining risks](../../../apps/workspace/evidence/product-workspace/README.md). The review covered source and recorded evidence. Independent usability, WebKit compatibility, performance on large connected graphs and full MVP readiness remain unverified.

After merge, Personal-use Evaluation 01 should follow one owner-selected complex task across at least two sessions. Record friction, unexpected behavior and workarounds without publishing private conversations or credentials. Use those observations to prioritize MVP 02. Defer grouping, new Artifact types, packaging and broad redesign until that review.
