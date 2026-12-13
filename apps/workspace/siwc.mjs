import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { ProviderError, readJSON } from "./provider-errors.mjs";

const issuer = "https://auth.openai.com";
export const resource = "https://api.openai.com/v1";
const registration = "dynamic_agent_client";
const direct = "chatgpt.tokens.use.direct";
const random = () => randomBytes(32).toString("base64url");
const unauthorized = () => new ProviderError("authentication");
const validClient = (id) => typeof id === "string" && /^[\w.-]{1,256}$/.test(id) && id !== registration;
export const allowed = (session) =>
  Boolean(session?.scopes.includes(direct) && session.scopes.includes("resource.invoke"));

export function authorize(origin, host, account, consent = false) {
  const state = random(),
    nonce = random(),
    verifier = random();
  const redirect = origin + "/auth/callback";
  const client = account?.client;
  if (client && !validClient(client)) throw unauthorized();
  const query = new URLSearchParams({
    client_id: client || registration,
    ext_agent_host_id: host,
    ...(!client && { agent_name_hint: "Thinkspace" }),
    response_type: "code",
    redirect_uri: redirect,
    scope: "openid profile email offline_access resource.invoke " + direct,
    resource,
    state,
    nonce,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    ...(consent && { prompt: "consent" }),
  });
  return {
    state,
    nonce,
    verifier,
    redirect,
    client,
    subject: account?.subject,
    expires: Date.now() + 10 * 60_000,
    url: issuer + "/api/accounts/authorize?" + query,
  };
}

async function identity(fetcher, jwt, client, pending) {
  const decode = (s) => JSON.parse(Buffer.from(s, "base64url").toString());
  try {
    const [header, payload, signature, ...extra] = jwt.split(".");
    const { alg, kid } = decode(header);
    if (alg !== "RS256" || !kid || !signature || extra.length) throw unauthorized();
    const { keys } = await readJSON(
      await fetcher(issuer + "/.well-known/jwks.json", {
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
      }),
    );
    const jwk = keys.find((k) => k.kid === kid && k.kty === "RSA" && (!k.use || k.use === "sig"));
    if (
      !jwk ||
      !verify(
        "RSA-SHA256",
        Buffer.from(header + "." + payload),
        createPublicKey({ key: jwk, format: "jwk" }),
        Buffer.from(signature, "base64url"),
      )
    )
      throw unauthorized();
    const { iss, aud, azp, sub, nonce, exp, nbf, email } = decode(payload);
    const audience = Array.isArray(aud) ? aud : [aud];
    const now = Date.now() / 1000;
    if (
      iss !== issuer ||
      !audience.includes(client) ||
      ((audience.length > 1 || azp) && azp !== client) ||
      !Number.isFinite(exp) ||
      exp <= now ||
      (nbf !== undefined && !(nbf <= now)) ||
      nonce !== pending.nonce ||
      typeof sub !== "string" ||
      !sub ||
      (pending.subject && pending.subject !== sub)
    )
      throw unauthorized();
    return { subject: sub, email: typeof email === "string" ? email : null };
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    throw unauthorized();
  }
}

async function grant(fetcher, fields) {
  return readJSON(
    await fetcher(issuer + "/api/accounts/oauth/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      body: new URLSearchParams({ ...fields, resource }),
    }),
  );
}

function session(result, previous) {
  const { access_token: access, refresh_token: refresh, expires_in: ttl, scope, token_type: type } = result;
  const scopes = typeof scope === "string" ? scope.split(/\s+/) : (previous?.scopes ?? []);
  // A validated identity can survive a declined plan grant without a bearer.
  if (!previous && !access && !scopes.includes(direct)) return { scopes, refresh };
  if (
    typeof access !== "string" ||
    !access ||
    !/^Bearer$/i.test(type) ||
    !Number.isFinite(ttl) ||
    ttl <= 0 ||
    (previous && (!refresh || typeof refresh !== "string"))
  )
    throw unauthorized();
  return { access, refresh, scopes, expires: Date.now() + ttl * 1000 };
}

export async function exchange(fetcher, pending, query) {
  if (
    !pending ||
    pending.expires <= Date.now() ||
    query.get("state") !== pending.state ||
    ["state", "client_id", "code", "error"].some((k) => query.getAll(k).length > 1)
  )
    throw unauthorized();
  if (query.has("error"))
    throw new ProviderError(query.get("error") === "access_denied" ? "declined" : "authentication");
  const client = query.get("client_id") ?? pending.client;
  if (!validClient(client) || (pending.client && pending.client !== client) || !query.get("code"))
    throw unauthorized();
  const result = await grant(fetcher, {
    grant_type: "authorization_code",
    client_id: client,
    code: query.get("code"),
    code_verifier: pending.verifier,
    redirect_uri: pending.redirect,
  });
  const verified = await identity(fetcher, result.id_token, client, pending);
  // Discard the ID token after verification. No token hints in browser URLs.
  return { ...verified, client, session: session(result) };
}

export async function renew(fetcher, account) {
  if (!account.session?.refresh) throw new ProviderError("expired");
  return session(
    await grant(fetcher, {
      grant_type: "refresh_token",
      client_id: account.client,
      refresh_token: account.session.refresh,
    }),
    account.session,
  );
}

export async function revoke(fetcher, { client, session }) {
  if (!session?.refresh) return true;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await delay(400);
    try {
      const options = { redirect: "error", signal: AbortSignal.timeout(5000) };
      const config = await readJSON(await fetcher(issuer + "/.well-known/openid-configuration", options));
      if (config.issuer !== issuer || config.revocation_endpoint !== issuer + "/api/accounts/oauth/revoke")
        return false;
      const response = await fetcher(config.revocation_endpoint, {
        ...options,
        method: "POST",
        body: new URLSearchParams({
          client_id: client,
          token: session.refresh,
          token_type_hint: "refresh_token",
        }),
      });
      if (response.status < 500) return response.status === 200;
    } catch {
      /* Retry once, then disclose unconfirmed remote logout. */
    }
  }
  return false;
}
