# ADR 0008 · Compact generation and explicit recovery

**Proposed for product and architecture review.** Implemented in the local Workspace branch. ADRs 0006 and 0007 remain the accepted baseline.

## Decision under review

Append [the tested guidance](../../../apps/genui-lab/workspace/compact.mjs) when preparing new requests. Keep task rules in user content. Use shallow named expressions for meaningful intermediate results. Every reference expands during inspection, so avoid multi-branch chains even when runtime evaluation caches named values. Delegate display precision to Table and sort numeric scores before display. Retain complete regeneration, the 2,048 completion cap, the existing catalog, admission policy and isolated Worker.

[Matched evidence](../../../apps/workspace/evidence/recovery/README.md) meets the predeclared two-delivery threshold, entirely on one task. The extra instructions also reach text requests. Track text restraint, complex holdouts, latency and token tails in a larger evaluation before broader adoption. The pilot provides no basis for increasing budgets, adding functions, promoting experimental patches or retrying automatically.

## Failure and recovery

Keep the existing publication checks. A failure may add a stage to the attempt alongside its diagnostic. Existing records remain readable. The latest failure opens in the owning composer with a summary, publication consequence and actions. Previous attempts and submitted context remain inspectable.

- Retry invokes the stored request input and configuration even across changes to the system prompt. It creates an attempt and leaves the current draft alone.
- Revision copies the original prompt into an empty editable draft and can append advice. Only the normal Send or Regenerate action accepts it. Conversation captures already travel with accepted history. A refinement has no user message, so its direct attachments are copied. Acceptance compiles current context and uses the current Artifact baseline. The previous request remains intact.
- A publication conflict requires a new refinement. An unsaved result retains its separate save path. Neither failure nor cancellation of draft editing authorizes a new model call.

The suggestion is a starting point. Explicit editing may be necessary for an incompatible contract, conflicting history or the existing input byte limit. A successful admission cannot certify business semantics. Review the suggestion with users, particularly for non-interactive responses, and evaluate more precise Worker error attribution separately.
