# PR #10 · Model and account review

2026-12-13 · [Review of a664d6d](https://github.com/canmor/thinkspace/pull/10#pullrequestreview-6317015614) accepted the local product direction and core architecture. [ADR 0012](../../../../../docs/architecture/adr/0012-provider-accounts.md) records the decisions and limits. This follow-up uses synthetic credentials and controlled Responses. The [original live observations](../README.md#observed-siwc-results) remain the only plan evidence. No new sign-in, plan use or API billing was needed for these regressions.

## Reproduction and results

The [13 focused cases](../../../providers.test.mjs) ran against a clean export of a664d6d with only the new test file substituted. [Ten failed and three controls passed](before.txt). All 13 passed after the fixes. Counts below come from the final runs in a separate copy of the tracked sources with the locked dependencies. No personal workspace or normal vault was opened.

| Finding | Observed on a664d6d | After the fix |
| --- | --- | --- |
| R10-01 | Retrying after a failed rotation write increased the synthetic HTTP count from 9 to 11. After unconfirmed revoke and a failed local write it rose from 12 to 13. | Both counts stay fixed across repeated use and restart. The affected session is absent on disk. The second registration still works. A different subject cannot reconnect. Verified sign-in to the original registration restores use. |
| R10-02 | T1 delivered provisional text. A second workspace rotated to T2 and completed. A late quota or consent failure on T1 left the registration available after restart. | The first attempt fails with no assistant message or Artifact. The restriction survives restart and blocks a third inference. Explicit Resume after quota uses T2 on the original plan. A stale expiry or an old stream after reauthorization cannot invalidate the replacement. |
| R10-03 | Direct finish persisted 16,002 UTF-8 bytes of text and accepted duplicate state overrides on a refinement. | The shared decoder rejects both with a durable admission failure. Empty content, extra fields, an unknown block and an incorrect version also fail. Valid text publishes. Valid refinement retains 67 over the proposed 25 and independently evaluates the remaining value to 83 out of 150. |

The fault checks also cover a missing initial recovery write, failed API key removal, a failure after the credential file was replaced, a persisted original Retry and a quota rejection during refresh. The browser exercises the settings warning after two unconfirmed revocation attempts and a failed save, restarts the disposable server, and completes local removal with no more provider calls. A disk that cannot save even the first marker provides no guarantee across restart. The UI directs the owner to repair storage and disconnect remotely. A real account resumed with its macOS Keychain key remains a separate personal-use acceptance check.

## Regression controls

- [Workspace 45/45](workspace.txt), including the 23 provider tests, SQLite acceptance, retry, migration, attribution and stale refinement checks.
- [GenUI 35/35](genui.txt), including independent Worker network denial, admission budgets, delayed evaluation, archived replay and control migration.
- [Nine browser runners](browser.json) exited successfully. Responsive checks covered 1,231 controls in 36 states. Context Fidelity retained the reviewed reference and value at the gate, rejected stale context with zero provider calls, preserved the draft and allowed one reviewed resend. The archived recovery flow retained its expected expansion and truncation failures before success.
- Both Vite builds passed. Existing bundle size and React Flow directive warnings remain. Node 26 imports the browser decoder directly using explicit TypeScript extensions. No change to a dependency, catalog, Worker permission, database schema or original live receipt.

Use the [controlled reproduction commands](../README.md#reproduce). For the focused cases alone, build the workspace first, then run the following from the repository root.

```sh
node --test --test-timeout=15000 --test-name-pattern=R10 apps/workspace/providers.test.mjs
```

To repeat the failing comparison, export a664d6d into an empty directory, copy the current `apps/workspace/providers.test.mjs` over the exported test file, install the locked dependencies there and repeat the workspace build and focused command. A nonzero exit is expected for this comparison.
