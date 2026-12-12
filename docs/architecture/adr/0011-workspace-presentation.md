# ADR 0011 · Responsive Canvas and workspace controls

**Proposed · 2026-12-13**. Implemented for local review against f199586. [ADR 0010](0010-product-workspace.md) remains the accepted product baseline. The [screenshot review](../../../apps/workspace/evidence/workspace-polish/README.md) uses controlled inputs. Personal-use Evaluation 01 remains open.

## Context

At 375 pixels the title bar overflowed, Canvas controls covered Send and Focus opened below the visible area. In a longer session a late Worker render could scroll a historical reply out of view. Fixed captures and current Artifact values took separate reading passes to compare.

## Presentation choices

- Keep the English workspace, first question and optional named creation. Group workspace selection, search and Focus in the header. Keep location, activity, drafts and the writing target together. Retain native selects and native dialogs. Give the zoom controls a dedicated row inside the React Flow provider, outside the pan and zoom surface.
- Center the measured welcome card, then reserve space for a full reply. Resize around the reading position. Route connections from facing sides and separate overlapping routes above a row. Placement and link provenance still come from the document. Fit View preserves the overview, while Locate opens one object at reading scale.
- Use one mounted editor per object. At widths up to 720 CSS pixels Focus fills the work area. Locating another object reveals the Canvas after pending interactions finish. Short windows use one scroll area inside the card. Search and Focus support keyboard dismissal. Honor reduced motion for programmatic navigation and transitions.
- Follow the newest answer through asynchronous measurement until the reader scrolls away or chooses a historical result. Preserve the Activity destination and the explicit Latest action. Show a draft retry only on failure of the current edit revision.
- Match captured and live parameters by binding and display each revision's own labels and choices. Retain the raw details and explicit replacement step. Use a non-interactive value span for range controls so the native label names the range. This small rendering change also applies to the lab. Catalog types, binding contracts, admission, execution and independent numeric oracles stay unchanged.

## Review corrections

- A mobile navigation request waits for the outgoing Focus interaction. Only a successful handoff changes the writing target, reveals a card or acknowledges a reply. A later Focus request can supersede the wait.
- Observe the full message stream as well as its scroll viewport. When an earlier interactive answer changes height, keep following the end or realign the explicit Activity result. Manual scrolling releases the anchor.
- Check workspace membership for both kinds of creation receipt. A failed or malformed list keeps the read-only recovery guard in place. A valid list that excludes the workspace ends the check. On reload, show the missing discussion notice and allow navigation in the current database. This keeps the identifier-only recovery marker and write-once behavior of ADR 0010.

## Consequences

The footer consumes some vertical space. Mobile Focus trades simultaneous viewing for a full-width editor. Long content scrolls, and the compact overview prioritizes navigation. Links can still cross with arbitrary manual placements. No schema, dependency, provider, compiler, request, storage or permission changes. These are view changes and can be reverted without migrating any workspace.

## Validate

Recheck source selection, history navigation, writing and attachment comparisons during personal use. The controlled Chromium evidence does not establish WebKit support, device keyboard behavior or usability with assistive technology.
