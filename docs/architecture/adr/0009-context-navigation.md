# ADR 0009 · Context and navigation on the Canvas

**Proposed for product and architecture review, 2026-12-12.** Based on merged PR #7 at 238f0ff. The [journey and findings](../../../apps/workspace/evidence/navigation/README.md) extend Product Experience Validation 01.

## Requirements and boundaries

The increment requires identifiable sources, explicit fixed capture, a faithful preview, background awareness, local navigation and resume. Preserve the accepted [integrated workspace](0006-integrated-walking-skeleton.md), [Topic and request model](0007-canvas-topic-and-request-acceptance.md) and [recovery behavior](0008-generation-recovery.md). No change to generation, admission, concurrency, semantic storage or compiler selection. The interaction details below are proposals.

## Interaction choices

Keep selection, writing and Focus independent. **Locate** selects and centers one object. **Writing to** returns to the current editor. **Resume draft** explicitly selects a draft and makes it the writing target. This avoids fitting a large graph to read one answer. Topic headings show segment type. Collapsed Topics retain a count, last excerpt and applicable activity. A mounted message list follows appends within 24 pixels of the bottom. **Latest** returns to the end locally. No global relayout on arrival.

Canvas message and path actions freeze the list displayed in a confirmation dialog for the current writing target. The inspector picker binds to its own composer and opens the same dialog. A path includes inherited history and every own segment through the displayed endpoint. A message uses its canonical owner. The picker lists each own message once. Titles, display ordinals, current segment, owner-relative position and decoded block text distinguish equal excerpts. Only the existing decoder interprets assistant envelopes. An unavailable response gets a fallback. Interactive message details show the original specification and overrides. An independently promoted Artifact shows its current revision, labeled values and output before the existing explicit capture operation. The operation waits for pending interactions and re-evaluates state through the restricted Worker. A live comparison subscribes to the committed Artifact. Only explicit replacement changes an attachment.

## Fidelity

The inspector renders included and excluded entries from compiler v2. It partitions the history entry by message owner for display. All message bodies and capture values come from the entry. Names and Topic locations describe the current graph and may change. Submitted context reads stored generation or request input. A refinement additionally supplies the committed source and state with its instruction.

The browser compiles again in the ordered acceptance queue. The trusted server prepares its own input and checks equality through the existing submission gate. A supplied refinement baseline must also match. Older local callers may omit the preview fields. A proposed fork uses the draft identity as a temporary history container and the existing parent anchor. Acceptance checks that container and substitutes only its source and snapshot identifiers for the new child before comparison. A mismatch leaves the durable fork and draft untouched. Existing idempotent replay returns its saved input. No presentation field enters compilation.

## Activity and persistence

Derive status from durable requests and identify a result by request, latest attempt and status. Successful conversation navigation resolves the reply to its owning segment. Failed requests retain recovery in the writable composer, including after a split. A successful refinement points to its generation in revision provenance. The count includes waiting and unacknowledged outcomes. Only choosing a terminal activity or its badge acknowledges that outcome. Viewing a card, scrolling and mounting do nothing. A retry has a fresh identity. Failure diagnostics remain accessible after acknowledgement.

Store view metadata in browser local storage under a versioned workspace key. This includes target, selection, explicit Focus binding, completed viewport movement and acknowledgements. Restore only placed objects, valid target kinds and finite supported zoom. Fall back to the first conversation tail and offer the draft list. Restore never sends a draft or retries an interrupted request. Existing reconciliation of a still-running attempt on the same server remains intact.

This keeps view writes out of SQLite transactions and avoids conflicts with semantic saves. Browser data clearing loses view metadata. Multiple tabs may replace each other's local view. Inner scroll offsets, a cross-device reading cursor, per-user acknowledgement sync and separate zoom render modes remain outside this implementation.
