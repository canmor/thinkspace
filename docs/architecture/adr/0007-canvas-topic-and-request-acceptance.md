# ADR 0007 · Accept Canvas requests with stable Topic history

**Accepted for the local Canvas-first implementation on 2026-12-11.** The task adopts the defaults in the Canvas-first handoff for this increment. ADR 0006 continues to govern the trusted local app and restricted GenUI baseline. The broader Conversation, Context and Artifact proposals retain their existing status.

## Context and drivers

The walking skeleton coupled Canvas selection to the composer. Choosing an Artifact could discard a prompt, and a reply could replace the workspace snapshot that existed before the Provider call. Immediate branching also persisted graph structure before the user had chosen to send.

The Canvas must support writing, interacting with Artifacts, attaching fixed values, and branching with Focus closed. The host must preserve an Artifact's origin, a message's owner, and the exact input sent for every accepted request. Filesystem and Provider failures have distinct recovery paths.

## Decision

- **Topic identity.** A Conversation retains its ordered messages and parent anchor. Topic segments cover consecutive ranges of its own messages. Each Conversation has one writable tail. A closed segment ends at an assistant message. Placement is keyed by the presented Topic, Artifact or ForkDraft. Branch and derived edges resolve the canonical anchor to its current segment.
- **Drafts and views.** Selection, the active input target and the Focus binding change independently. Canvas and Focus use the same target-specific draft and Artifact state. A workspace can hold one unsubmitted ForkDraft. Replacing it requires explicit action. Cancel restores affected view references when they still point to the canceled draft.
- **Acceptance.** SQLite commits the draft revision, submission key, canonical target, history boundary, fixed Provider input and accepted request together with the user message. A ForkDraft adds its branch and segment changes in that commit. A Refine request records the Artifact revision and state as its publication baseline.
- **Attachment capture.** Each input target blocks submission from the start of an Artifact capture or update through the draft write. A failed capture or write keeps the last saved attachments and blocks submission until the user retries capture or dismisses the failure. Text edits queued during capture preserve the saved attachment set.
- **Submission and continuation.** Send fixes the draft version when clicked after capture has settled. The accepting write runs in order after the earlier saves. Text typed after the click goes to the next draft. Its save follows acceptance and takes attachments from the saved draft at that point. Successful acceptance consumes the old attachments, and a rejected acceptance retains the saved ones. A successful first Fork submission routes subsequent edits to the new Conversation.
- **Workspace navigation.** Switching and creating workspaces pause while a submission waits for an Artifact interaction or acceptance. After acceptance, navigation joins the write queue behind continuation saves and can proceed while the Provider runs. A draft that still needs saving keeps the current workspace and editor open for retry.
- **Execution.** The server claims an attempt after acceptance. It tracks one in-flight request per workspace. The browser admits the candidate through the existing restricted Worker and trusted Surface. Publication reads the latest workspace, checks the attempt, and writes the result by request ID. Refine also checks revision and state against the accepted baseline. A retry sends the recorded input with a fresh attempt ID. An unfinished result remains available for publication retry while the process survives. Restart marks pending requests interrupted and needs an explicit retry.
- **Context.** Compiler version 2 draws historical evidence from accepted inputs and legacy generation envelopes reachable through the selected history boundary. It keeps the first occurrence of each historical capture identity. Persistent references retain their scope. New attachments belong to the draft and its accepted request. Context is compiled before appending the accepted user message. Required Artifact evidence still passes through the existing server-side admission gate.

## Alternatives and rationale

Reassigning the shared prefix to a new Conversation would require rewriting message owners, Artifact origins and historical references. Segments preserve those identifiers and let multiple forks reuse a boundary.

Saving a whole response-time copy of the workspace would couple Provider latency to all writes. Separate acceptance and publication transactions allow slider and placement writes while the Provider runs. An optimistic workspace revision preserves SQLite's short commit boundary.

Resolving historical evidence from an Artifact's latest state would change the meaning of old prompts. Read fixed captured inputs from the request or generation associated with a message. Keep the version-1 envelopes and Provider messages as stored.

## Consequences and verification

Schema 2 adds document fields inside the existing SQLite table. The model call remains serialized per workspace, and tabs that edit the same workspace can receive a revision conflict. Results that have only reached process memory are recoverable while that process lives. Required historical evidence can eventually exceed the byte budget. The host reports that condition and keeps the draft.

See the [migration and run instructions](../../../apps/workspace/README.md) and [acceptance results](../../../apps/workspace/evidence/canvas-first/README.md) for the R-01–R-13 and AC-01–AC-22 evidence.
