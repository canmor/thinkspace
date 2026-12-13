# Thinkspace workspace

Run from the repository root with Node 26.7.0 and npm. The local Web application uses the GenUI Lab's locked dependencies and a separate Vite entry. The trusted server binds to the IPv4 loopback interface.

```sh
npm ci --prefix apps/genui-lab
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
node apps/workspace/server.mjs
```

Open [the workspace](http://127.0.0.1:4178) on this computer. The default database is `~/.thinkspace/workspaces.sqlite`. Set `THINKSPACE_DB` to use a different local file. Workspace content and submitted context are stored locally in plaintext. Submitted content goes to OpenAI.

## Model settings

Choose **Set up model** in the header. The account icon opens the same settings on small screens. No environment file is required. A first question stays editable while you connect.

- **ChatGPT plan** · Choose **Continue with ChatGPT**, authorize in the OpenAI tab, then return to Thinkspace. Eligible plan or credit use requires a separate grant. If disabled, choose **Enable plan use**. Choose **Load models** for the intended registration. Equal emails can have distinct registration labels.
- **API billing** · Choose **Add API key**, paste your own OpenAI API key into the masked field and choose **Connect key**. This uses separate API billing. Never paste credentials into a prompt. Removing a key in Thinkspace does not revoke it at OpenAI.
- Select a listed model and choose **Verify and use model**. This spends one short synthetic request on the selected account. Only a completed strict response activates the choice. Some listed models may fail verification. Use **Refresh list** to check availability. Switching back to a previously verified account checks the catalog again.
- The composer identifies the billing method. **Submitted context** shows the stored choice and reported usage when present. **Retry original request** retains the accepted account and model. **Create revised request** uses current settings at the next send. A removed key or an old request without a registration cannot use another connection automatically.
- For a limit, check [ChatGPT usage](https://chatgpt.com/settings/usage) or [API usage](https://platform.openai.com/usage) and explicitly resume when available. For revoked credentials, sign in again or add a replacement key. **Sign out** attempts remote revocation and clears the local session. If the app cannot confirm revocation, disconnect it in ChatGPT settings.
- If **Connection disabled** appears, check protected storage. After a failed session update, use **Sign in again** on the original registration. If sign-out was uncertain, use **Retry local sign-out** after repairing storage and disconnect Thinkspace in ChatGPT settings. For an API key, retry **Remove key** or revoke it at OpenAI. If storage could not save the recovery record, restarting can load the previous credentials. Resolve the warning before restarting.

[Official integration gate, reproducible tests and limitations](evidence/providers/README.md) · [Accepted local architecture](../../docs/architecture/adr/0012-provider-accounts.md)

## Local storage and recovery

One loopback server owns `~/.thinkspace/providers`. On macOS the login Keychain holds the key for the encrypted account file. On other supported POSIX hosts the account file contains **plaintext credentials** protected by an owner-only directory and file. The SQLite workspace contains **plaintext content**, including submitted context. A disposable `THINKSPACE_DB` still shares the normal account settings. The historical lab uses its own environment-key adapter.

Stop the server before taking a consistent local backup or restoring data. Protect the database and any SQLite sidecar files together. Back up the vault separately with restricted permissions and protect the corresponding macOS Keychain key. Restoring a workspace alone does not restore its authorizations. Keep the current vault when restoring older workspace data. Never roll back to a vault with superseded tokens or signed-out connections. If the vault or wrapping key is lost, reconnect explicitly. Requests whose original registration is unavailable require **Create revised request**. Real-account restoration through the normal macOS Keychain still needs a separate owner-authorized restart check.

## Work on the Canvas

1. Type a first question and choose **Start thinking**, or create a named workspace first. The default Topic is Exploration. Select its heading and use **Rename** to change it. For an interactive example, ask for the B03 comparison matrix with weights 40, 25 and 35 and synthetic scores.
2. Change a weight, then choose **Open as workspace artifact**. Select and edit the Artifact. Choose **Attach to current request** to capture its state for the input target shown in the toolbar. Compare **Captured** with **Live** if the source changes. Only **Update to current** replaces the draft's capture.
3. Choose **Open Focus** (the split-pane button) on a Topic or Artifact for a larger view. Focus opens beside the Canvas on a wide screen and fills the work area on a phone. Use **Close Focus** or press Escape in the pane to return. While a request is running, update parameters, move nodes or edit the next draft. The reply appears on its accepted Topic.
4. Choose **Branch here** on an assistant answer. The ForkDraft can be canceled until its first send is accepted. The original Topic then shows a shared prefix and a continuation beside the new branch.
5. Choose **Refine artifact** to edit the Artifact with a dedicated composer. A revision that conflicts with a parameter change reports the conflict and retains the latest saved parameters.
6. Inspect **Submitted context** on an answer or request to see its captured inputs. On restart, an interrupted request offers **Retry original request** with its original input.

## Find and combine ideas

- Use **⌘/Ctrl+K** to find workspaces or current Topics and promoted Artifacts by title or excerpt. Enter opens the first match. Use the arrow keys or Tab to choose a result and Escape to close search. Open the sidebar at the top left to list or create workspaces. Use **＋ Topic** for a separate path.
- Drag a heading to move one card. Pan the background, use the bottom zoom controls or Fit View, and use **All links** to reveal context and provenance. The minus and expand buttons override automatic detail. Click a composer to choose the writing target. **⌘/Ctrl+Enter** submits it.
- Shift-click headings or press their **+** buttons to select two or more sources. Choose **Create discussion with selected sources**. Review each fixed path or Artifact, name the destination, then cancel or create the discussion. Creating it saves a draft without spending a model call. Review **Context inspector** before sending. You can remove a source, replace a changed Artifact or explicitly review a longer path. An individual message stays fixed.
- Before creation, the landing question survives reload in the same browser tab if session storage is available. After creation, SQLite owns saved drafts. Local storage remembers the workspace, active editor, selection, Focus, detail overrides, viewport and acknowledgements. Use the same origin to return. A server restart never resubmits a draft.

For a disposable workspace use `THINKSPACE_DB="$(mktemp -d)/workspace.sqlite" node apps/workspace/server.mjs` from the repository root. Keep the credential server-side. The loopback app stores plaintext locally and sends submitted content to the configured provider. Stop with Ctrl+C. See [product validation](evidence/product-workspace/README.md) for isolated automated runs.

If a creation response is lost, the app checks SQLite for the destination. **Check again** repeats only the read-only checks. Restore the server connection before checking. A recovered first question stays editable until you explicitly send it. If the lookup confirms there is no destination, retry with the retained input. When a reloaded tab cannot find a pending discussion in the current database, check the workspace and database selection before recreating it. Keep the same tab open while checking, especially if session storage is unavailable. [PR #9 review evidence](evidence/product-workspace/review/README.md)

## Schema-1 migration and recovery

On the first workspace read through the application, the server validates the schema-1 document and writes the schema-2 document in one revision-checked SQLite update. Conversation and message IDs, Artifact provenance, revisions, captures and archived generations are preserved. Legacy placements move into the placement map under their original object IDs. Open Topic segments retain Conversation IDs. Existing branch anchors create shared boundaries and legacy continuous references remain persistent.

Before upgrading an existing local workspace, close the server and keep a copy of the database. SQLite table layout and `PRAGMA user_version` remain at 1. The workspace document carries schema 2 after migration. For the earlier app, use the schema-1 backup. If validation or the migration write fails, the server reports the error and retains the original database row.

Accepted requests and later saved drafts survive a restart. The server labels accepted and running requests interrupted when it starts because an unfinished Provider attempt may have advanced remotely. Explicit retry creates a fresh attempt from the saved input. An unsaved Provider result can be published again in the same server process with **Save result again**.

## Verification

Run from the repository root with the pinned Node and npm dependencies.

```sh
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
node --test apps/workspace/*.test.mjs
(cd apps/genui-lab && npx --no-install playwright install chromium)
npm run build --prefix apps/genui-lab
npm test --prefix apps/genui-lab
node apps/genui-lab/workspace/journey.mjs /tmp/thinkspace-canvas-review
node apps/genui-lab/workspace/visual-journey.mjs /tmp/thinkspace-visual-review
```

[Responsive layout evidence](evidence/workspace-polish/README.md) includes before and after images, failure cases, the scoring method and the full set of verification commands.

Use a fresh journey output directory. The browser runner uses a controlled asynchronous Provider and a separate temporary SQLite database. It records screenshots, exact synthetic Provider inputs and structure readback. The verification commands issue no real model requests. See the [Canvas acceptance results](evidence/canvas-first/README.md), [historical walking-skeleton evidence](evidence/README.md) and [ADR 0007](../../docs/architecture/adr/0007-canvas-topic-and-request-acceptance.md).

## Recover a failed request

The latest failure opens in its Topic or refinement composer. **Retry original request** makes another provider call using the exact accepted messages and settings, even if the draft or defaults have since changed. **Create revised request** prepares an editable draft. Finish or clear any existing draft first. Review the advice and use **Send message** or **Regenerate artifact** to submit a new request with current context. The previous request remains available. When the Artifact revision or values have changed, the original refinement cannot be retried. Create a revised request against the current Artifact. Fixed refinement attachments keep their saved values unless explicitly updated. Conversation captures remain in history. Review conflicting instructions such as a requested control rename before sending.

See the [pilot, recovery screenshots and regression commands](evidence/recovery/README.md) and [proposed ADR 0008](../../docs/architecture/adr/0008-generation-recovery.md).

## Context and navigation review

Use **Locate** to reveal an object without changing the writing target. **Preview message** and **Preview full path** open a confirmation for that target. **Preview historical path** stops at the selected closed Topic’s final answer. If context or the refinement baseline changes while submission waits, review the updated values and send again. The **Context inspector** picker belongs to its own draft. Review labeled captures and omissions there, then compare with **Submitted context** after acceptance. **Activity** opens a result and acknowledges it. **Writing to** returns to the editor. **Resume draft** explicitly changes targets. Use the same browser origin to restore the workspace view.

[Follow-up findings, recording and reproduction](evidence/navigation/README.md) · [Proposed ADR 0009](../../docs/architecture/adr/0009-context-navigation.md)
