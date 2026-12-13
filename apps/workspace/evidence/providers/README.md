# MVP 02 · Official access feasibility gate

2026-12-13 · starting point 2a0623a on origin/main. The older MVP 01 live receipt covers Chat Completions with a key only. [PR #10 follow-up](review/README.md) records local acceptance under A-05 and the subsequent controlled checks. The original account-specific A-06 observations below remain unchanged.

## Before implementation

- [Quickstart](https://developers.openai.com/siwc/quickstart) and [deployment scope](https://developers.openai.com/siwc/token-sharing-open-source) cover this locally hosted, personal deployment. Eligible Plus/Pro access depends on the signed-in account, workspace, region, consent and policy. No finding about paid or remote distribution.
- Public [issuer metadata](https://auth.openai.com/.well-known/openid-configuration) responded over HTTPS. Observed RS256, S256, authorization code, refresh, public-client authentication, JWKS and revocation. Its generic identity scope list alone does not establish inference authority.
- [Registration](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) documents dynamic registration, a per-installation host ID, loopback callback and issued client per account/workspace. Require validated identity and the returned direct use grant separately. [Sessions](https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions) require serialized rotation and disconnect handling.
- [Catalog and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) document account-ordered visible slugs and streaming Responses. [Preview restrictions](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations) rule out the old body, including a server output-token cap on the plan path. No public guarantee that a listed model accepts the [strict structured format](https://developers.openai.com/api/docs/guides/structured-outputs) and this exact schema.
- Gate each registration/model with explicit synthetic inference before use. Stop on denial, failed discovery, unsupported strict format or missing terminal completion. Do not relax admission or change billing. [Usage and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery) includes failures after deltas. A limit can be app-specific. Offer [Manage usage](https://chatgpt.com/settings/usage) without guessing a reset.

The public route warranted a guarded implementation. A real grant and completed synthetic request are required before a model can be used.

## Observed SIWC results

Both sessions used the public browser consent flow with fresh, isolated hosts. No prior login, API key, private service, browser cookie or borrowed client identifier was used by the application. The user completed sign-in and chose the model. The first probe verified the wire contract while integration work continued. The second ran through product settings, the normal request lifecycle, admission and SQLite. Both test sessions signed out. Neither reported an unconfirmed remote revocation. Disconnecting a session can leave the registration visible in ChatGPT settings.

| Check | Result on this account | Reported input / output tokens |
| --- | --- | --- |
| Official registration and permission | Issued client, signed identity, correct audience and nonce, direct plan grant. 9 visible models from the authorized catalog. | — |
| Isolated probe | Strict production schema, synthetic text block, streamed completion, no workspace. | 218 / 29 |
| Product verification | The user selected gpt-6.2-sol. The exact strict test object completed. | 218 / 29 |
| Ordinary conversation | One accepted request and one attempt. Text only, no Artifact. Provider time 3,531 ms. | 997 / 53 |
| Interactive planner | One accepted request and one attempt on the same registration and model. Admitted slider and metric. Provider time 2,848 ms. | 1,261 / 86 |
| State | Changed the slider from 40 to 67. Stored remaining time became 53. A browser reload restored 67. | No new inference |

The product check used 2,644 reported tokens across three calls. The separate initial probe used 247. No price or remaining allowance is inferred. The report retains aggregate observations only. The disposable live check used a process-only encryption key, separate from the normal Keychain. A separate macOS test created a fresh Keychain wrapping key, saved a synthetic account, reopened it successfully and deleted the test item. No real credential or personal workspace was part of that storage test.

## Controlled review

The final workspace build passed 32/32 Node tests and all nine controlled browser runners below. The GenUI lab build and 35/35 browser tests passed. The Canvas journey completed 15 controlled calls. The responsive journey inspected 1,231 controls over 36 states. Navigation, context fidelity, the four-call product workshop and delayed interaction / receipt checks passed. Archived recovery reproduced the expansion and truncation failures before a successful revision. Vite retained the existing chunk-size and React Flow directive warnings.

The live check preceded final changes to error recovery and settings refresh. The final runs used controlled providers. No additional plan traffic was generated for those reruns.

[Synthetic account setup](setup.png) · [Plan model picker](plan.png) · [Mobile BYOK](mobile.png) · [Provisional text](stream.png) · [Admitted interaction](artifact.png). All screenshots are from the controlled runner with synthetic names and models.

- [Workspace tests](workspace.txt) and [GenUI regressions](genui.txt) include the original migration, draft, fork, snapshot, Worker network denial, admission, evaluation and recovery checks. No change to lockfiles, test oracles, execution permissions or catalog.
- The provider tests sign synthetic ID tokens with a fresh RSA pair. They cover wrong identity, client, nonce and signature, denial and identity-only grants, refresh rotation, reconsent, concurrent vault ownership, same-email registrations, revoked credentials, failed remote logout, interrupted and incomplete streams, late quota failures, unavailable service, unsupported models, changed settings, exact retries and forged publication.
- The [browser journey](../../../genui-lab/workspace/provider-journey.mjs) intercepts the official browser URL only inside an isolated test browser. It exercises the loopback callback and the real adapter against synthetic HTTP responses. A held stream shows prose before a durable message exists. Incomplete UI creates no Artifact. Explicit retry admits the complete interface. Switching to an API key and restarting preserves the SQLite document and state. The next request uses the selected API model. Checks cover foreign-origin rejection, key removal, logout and absence of synthetic secrets from the document and browser storage.

### Failures retained

1. The first disposable consent form returned an empty 404. A browser reproduction showed a null Origin under the form's no-referrer policy. Using same-origin referrer policy retained the exact local Origin check and allowed the public authorization redirect. The product uses a same-origin POST and a separate browser tab.
2. A first HTTP regression run reached 21/22 because sandboxed loopback listen returned EPERM. The permitted local run passed. No assertion was removed.
3. The first review-journey run failed the missing Compose workspace check. An extra startup settings operation violated the read-only list/read sequence. Startup now includes the safe account summary with the existing list response. The original recovery assertion passed unchanged.
4. The initial in-flight logout test hung because its synthetic event encoder was not imported. The corrected test observes provisional text, aborts the stream on logout and verifies that the other registration stays active.

## Reproduce

Use Node 26.7.0, npm 12.2.3 and the [locked setup](../../README.md#verification) with Chromium 159.0.8154.6. From the repository root, with loopback and local browser execution allowed, run the following offline provider checks.

```sh
(cd apps/genui-lab && npx --no-install vite build --config workspace.config.mjs)
node --test --test-timeout=15000 apps/workspace/*.test.mjs
npm run build --prefix apps/genui-lab
GENUI_PROVIDER_PREFLIGHT=openai npm test --prefix apps/genui-lab
out="$(mktemp -d)"
for script in provider-journey comparison visual-journey journey navigation-journey product-journey fidelity-journey review-journey recovery-journey
do
  node "apps/genui-lab/workspace/$script.mjs" "$out/$script" || exit 1
done
```

**Optional metered check.** Run `node apps/genui-lab/workspace/provider-live.mjs --live` only when ready to authorize up to three plan calls on a temporary registration. Open the printed local URL within 15 minutes. In Model settings sign in with ChatGPT, acknowledge the plan notice, load models and verify one model. Leave the first question blank. The script runs the two synthetic sends, verifies the changed value after reload and signs out. Do not enter private content or a key. A process interruption can prevent remote revocation. Disconnect the test registration in [ChatGPT settings](https://chatgpt.com/settings/usage) if necessary.

## Limits

Only one account and one selected plan model were exercised end to end. BYOK discovery and streaming, refresh, expiration, revocation failures, limits and other negative cases used controlled responses. No paid API-key call or deliberate exhaustion of a real limit. The model list is not a feature matrix. No effort settings, allowance predictions, remote deployment or support claims for other accounts. An interrupted stream can already have consumed usage. Older unbound requests require explicit revision. Browser and platform coverage is limited to local macOS and Chromium for automated UI checks. Broader quality and product readiness remain open.
