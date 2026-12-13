// For the archived MVP 01 --live experiments only. Their explicit environment
// key and measured Chat Completions arm must never resolve to a saved account.
import { request } from "../generation/v2/provider.mjs";

export async function legacyProvider(messages, configuration) {
  const credential = process.env.OPENAI_API_KEY || process.env.OPENAI_TOKEN;
  if (!credential) throw Error("The historical experiment needs an explicit API key");
  const { raw, status, diagnostic, latencyMs, usage } = await request(
    configuration.arm,
    messages,
    configuration.seed,
    credential,
    new AbortController().signal,
  );
  return { raw, status, diagnostic, latencyMs, usage };
}
