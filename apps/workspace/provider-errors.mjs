// Only these app-owned messages cross into the workspace. Provider bodies,
// request headers, URLs and exception strings may contain sensitive values.
export const guidance = {
  authentication: ["Authentication failed", "Sign in again or check the API key in Model settings."],
  declined: ["Authorization declined", "Continue with ChatGPT when ready to grant access."],
  consent: ["Plan use disabled", "Enable ChatGPT plan use in Model settings before sending."],
  expired: [
    "Session expired or revoked",
    "Sign in to the original account again or replace the revoked API key.",
  ],
  ineligible: ["Account or model unavailable", "Check account eligibility and refresh the model list."],
  unsupported: [
    "Unsupported model capability",
    "Choose another listed model and verify structured responses.",
  ],
  limit: ["Usage limit reached", "Review usage before resuming requests. No billing method was changed."],
  unavailable: ["Provider unavailable", "Check connectivity and try again later."],
  incomplete: ["Incomplete generation", "Ask for a shorter, complete response."],
  interrupted: ["Stream interrupted", "No completed response arrived. Review usage before retrying."],
  failed: ["Generation failed", "Review the request before retrying."],
  refused: ["Provider declined the request", "Review the request before submitting a revision."],
  settings: ["Review model settings", "Choose a provider and verify a model before sending."],
  changed: ["Model settings changed", "Review the active account and model before sending again."],
  legacy: [
    "Original account unavailable",
    "Create a revised request using your chosen provider. This request has no saved registration.",
  ],
  storage: [
    "Protected storage unavailable",
    "Unlock the login keychain or check local file permissions and restart.",
  ],
  reconnect: [
    "Session update could not be confirmed",
    "This connection is disabled. Check protected storage and sign in again to the original account.",
  ],
  disconnect: [
    "Sign-out not confirmed",
    "This connection is disabled here. Repair protected storage and retry sign-out before restarting. Disconnect Thinkspace in ChatGPT settings.",
  ],
  removeKey: [
    "Key removal could not be confirmed",
    "This connection is disabled here. Repair protected storage and remove the key before restarting or revoke it at OpenAI.",
  ],
};

export class ProviderError extends Error {
  constructor(kind, info) {
    super(guidance[kind].join(". "));
    this.kind = kind;
    this.info = info;
  }
}

export function safeError(error) {
  return error instanceof ProviderError ? error : new ProviderError("unavailable");
}

const revoked = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
  "token_revoked",
  "invalid_api_key",
]);
export function remoteFailure(response, body, fallback = "failed") {
  const detail = body?.error ?? body;
  const code = typeof detail === "string" ? detail : detail?.code;
  const status = response.status;
  const requestId = response.headers.get("x-request-id");
  const info = { status, shape: body?.error ? "error" : body?.detail ? "detail" : "other" };
  if (/^req_[a-z0-9_-]{1,100}$/i.test(requestId)) info.requestId = requestId;
  let kind = fallback;
  if (revoked.has(code)) kind = "expired";
  else if (
    ["subscription_sharing_usage_limit_exceeded", "insufficient_quota", "rate_limit_exceeded"].includes(
      code,
    ) ||
    status === 429
  )
    kind = "limit";
  else if (["chatpass_v2_scope_not_authorized", "chatpass_v2_invalid_authorization_context"].includes(code))
    kind = "consent";
  else if (code === "insufficient_scope") kind = "ineligible";
  else if (
    [
      "subscription_sharing_usage_unavailable",
      "subscription_sharing_user_unavailable",
      "server_error",
    ].includes(code) ||
    status >= 500
  )
    kind = "unavailable";
  else if (
    ["subscription_sharing_invalid_user", "invalid_client", "invalid_token"].includes(code) ||
    status === 401
  )
    kind = "authentication";
  else if (
    ["model_not_found", "subscription_sharing_user_not_eligible"].includes(code) ||
    status === 403 ||
    status === 404
  )
    kind = "ineligible";
  else if (
    ["subscription_sharing_unsupported_capability", "unsupported_parameter", "invalid_json_schema"].includes(
      code,
    )
  )
    kind = "unsupported";
  if (
    revoked.has(code) ||
    /^(subscription_sharing_|chatpass_v2_)[a-z_]{1,60}$/.test(code) ||
    [
      "model_not_found",
      "unsupported_parameter",
      "invalid_json_schema",
      "invalid_client",
      "insufficient_quota",
      "rate_limit_exceeded",
    ].includes(code)
  )
    info.code = code;
  if (["model", "input", "text", "text.format", "max_output_tokens"].includes(detail?.param))
    info.param = detail.param;
  return new ProviderError(kind, info);
}

export async function readJSON(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    if ((size += chunk.length) > 2_000_000) throw new ProviderError("unavailable");
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    /* status still matters */
  }
  if (!response.ok) throw remoteFailure(response, body);
  if (!body) throw new ProviderError("unavailable");
  return body;
}
