// Synthetic, process-local OpenAI boundary shared by Node and browser tests.
import { generateKeyPairSync, sign } from "node:crypto";
import { resource } from "./siwc.mjs";

export const prose = (text) => JSON.stringify({ version: "2b1", blocks: [{ type: "text", text }] });
export const delta = (text) => ({ type: "response.output_text.delta", delta: text });
export const complete = (text) => ({
  type: "response.completed",
  response: {
    status: "completed",
    output: [{ type: "message", status: "completed", content: [{ type: "output_text", text }] }],
    usage: { input_tokens: 10, output_tokens: 12, total_tokens: 22, ignored: "discard" },
  },
});
export const encode = (event) =>
  new TextEncoder().encode("event: " + event.type + "\r\ndata: " + JSON.stringify(event) + "\r\n\r\n");
export function stream(...events) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const event of events) {
          const bytes = encode(event);
          for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.slice(i, i + 3));
        }
        controller.close();
      },
    }),
  );
}
export function synthetic() {
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const publicKey = pair.publicKey.export({ format: "jwk" });
  const base64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const issuer = "https://auth.openai.com";
  const fake = {
    calls: [],
    grants: [],
    responses: [],
    claims: {},
    nonce: "",
    scope: "openid resource.invoke chatgpt.tokens.use.direct offline_access",
    ttl: 3600,
    revoked: 0,
    async fetch(url, options) {
      const body = typeof options.body === "string" ? JSON.parse(options.body) : null;
      fake.calls.push({ url, body, bearer: options.headers?.Authorization });
      if (url === issuer + "/.well-known/jwks.json")
        return Response.json({ keys: [{ ...publicKey, kid: "test" }] });
      if (url === issuer + "/.well-known/openid-configuration")
        return Response.json({ issuer, revocation_endpoint: issuer + "/api/accounts/oauth/revoke" });
      if (url === issuer + "/api/accounts/oauth/revoke") {
        fake.revoked++;
        return new Response(null, { status: fake.revokeStatus || 200 });
      }
      if (url === issuer + "/api/accounts/oauth/token") {
        const grant = Object.fromEntries(options.body);
        fake.grants.push(grant);
        if (fake.grantError) return Response.json({ error: fake.grantError }, { status: 400 });
        const payload = {
          iss: issuer,
          aud: grant.client_id,
          nonce: fake.nonce,
          sub: "test-sub",
          exp: Date.now() / 1000 + 600,
          email: "test@example.invalid",
          ...fake.claims,
        };
        const data = base64({ alg: "RS256", kid: "test" }) + "." + base64(payload);
        const signature = sign("RSA-SHA256", Buffer.from(data), pair.privateKey).toString("base64url");
        return Response.json({
          id_token: data + "." + (fake.badSignature ? "broken" : signature),
          scope: fake.scope,
          access_token: fake.identityOnly ? undefined : "synthetic-access-" + fake.grants.length,
          refresh_token: "synthetic-renew-" + fake.grants.length,
          token_type: "Bearer",
          expires_in: fake.ttl,
        });
      }
      if (url === resource + "/models") {
        if (fake.listError) return fake.listError();
        return Response.json({
          models: [
            { slug: "s2", display_name: "Second", visibility: "list" },
            { slug: "s0", display_name: "Hidden", visibility: "hide" },
            { slug: "s1", display_name: "First", visibility: "list" },
          ],
          data: [{ id: "api-A" }, { id: "api-B" }],
        });
      }
      if (url === resource + "/responses")
        return fake.responses.shift()?.(body, options) ?? stream(complete(prose("Ready")));
      throw Error("Unexpected endpoint");
    },
  };
  return fake;
}
