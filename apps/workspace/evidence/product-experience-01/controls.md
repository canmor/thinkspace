# Deterministic regression controls

The 2026-12-12 run used a clean Git archive of `4039312e767f6b912b3473a003e0c451d4739259`, with the repository's locked dependencies available locally. Versions were Node 26.7.0, npm 12.2.3, Playwright 1.65.1 and Chromium 159.0.8154.6. The browser journey used its own temporary SQLite database and an ephemeral loopback port. The GenUI suite's local preview used port 4187.

Run from a fresh checkout of that revision. Install the locked dependencies and pinned browser if needed.

```sh
npm ci --prefix apps/genui-lab
(cd apps/genui-lab && npx --no-install playwright install chromium)
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
node --test apps/workspace/*.test.mjs
npm run build --prefix apps/genui-lab
review_dir=$(mktemp -d /tmp/thinkspace-controls.XXXXXX)
GENUI_PROVIDER_PREFLIGHT=openai GENUI_REPORT="$review_dir/lab-tests.json" npm test --prefix apps/genui-lab
node apps/genui-lab/workspace/journey.mjs "$review_dir/canvas-journey"
```

Both builds passed. The workspace suite passed 10/10, including the HTTP admission gate. The GenUI suite passed 35/35, including the browser and restricted Worker network-denial check enabled by `GENUI_PROVIDER_PREFLIGHT=openai`. The Canvas journey recorded 12 accepted requests and 12 controlled Provider calls. Before and after the server restart, both counts remained 12 and the workspace document matched. The saved ForkDraft reopened with its earlier assistant anchor and second Artifact capture.

- AC-05. The held reply appeared on Exploration while the fork draft remained active.
- AC-15. The browser replayed the same submission key after losing the acceptance response following the SQLite commit. It received the same request ID, and the Provider was called once.
- AC-17. A drag changed the placement, a slider changed the Artifact state and the held reply arrived. All three writes survived together.

The following fields summarize the fresh `journey.json`.

```json
{
  "completedAt": "2026-12-12T02:17:59.291Z",
  "provider": "controlled",
  "requestsBeforeRestart": 12,
  "requestsAfterRestart": 12,
  "providerCallsBeforeRestart": 12,
  "providerCallsAfterRestart": 12,
  "restartMatched": true,
  "workerPolicy": "connect-src"
}
```

The full local `journey.json` from this run has SHA-256 `077c4471191f2f0ba02353e506b15d03edfb507a674425dbfd84fee471857d98`. The runner also writes four screenshots of the controlled path. Use a fresh output directory when rerunning.

The initial sandbox rejected local server startup with `listen EPERM` on `127.0.0.1`. The workspace suite passed nine tests in that attempt; the HTTP test, browser journey and GenUI preview could not bind their listeners. All loopback-dependent checks passed after approved local loopback escalation. These controls use only deterministic fixture and fault-injection inputs. They issue zero live model requests and establish no live generation-quality or usability result.
