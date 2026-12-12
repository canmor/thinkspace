import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { holdout, prompt, seeds } from "../generation/v2/plan.mjs";
import { request } from "../generation/v2/provider.mjs";
import { compact, conditional } from "./compact.mjs";

const out = process.argv[2];
const restraint = process.argv[3] === "--text";
const strategies = restraint ? ["compact", "conditional"] : ["baseline", "compact"];
const tasks = restraint ? ["T13"] : ["B03", "T11", "T12"];
const key = process.env.OPENAI_API_KEY || process.env.OPENAI_TOKEN;
if (!key || !out) throw Error("Provide credential and fresh directory");
const original = JSON.parse(await readFile(new URL("../../workspace/evidence/product-experience-01/receipts/first-run.json", import.meta.url))).requests.at(-1);
const { arm } = original.configuration;
const system = prompt(arm, "oui", "B03")[0];
if (createHash("sha256").update(system.content).digest("hex") !== original.input.systemPromptSha256)
  throw Error("Baseline drift");
await mkdir(out);
for (const seed of seeds) {
  for (const task of tasks) {
    const users = structuredClone(original.input.providerUserMessages);
    if (task !== "B03") {
      const history = JSON.parse(users[0].content);
      history.context.included[0].values = [];
      users[0].content = JSON.stringify(history);
      users[1].content = holdout[task];
    }
    for (const strategy of seed === seeds[0] ? strategies : strategies.toReversed()) {
      const messages = [structuredClone(system), ...users];
      if (strategy !== "baseline") messages[0].content += "\n" + (strategy === "compact" ? compact : conditional);
      const started = new Date().toISOString();
      const result = await request(arm, messages, seed, key, new AbortController().signal)
        .catch(e => ({ status: "provider-error", diagnostic: e.message }));
      const { rawResponse, ...response } = result;
      // Keep candidate content, never credentials, account metadata or HTTP error bodies.
      if (response.status === "truncated") response.partial = JSON.parse(rawResponse).choices[0].message?.content;
      const id = [task,seed,strategy].join("-");
      await writeFile(join(out,id+".json"), JSON.stringify({task,seed,strategy,arm,messages,started,response}, null, 2)+"\n");
      console.log(id, response.status ?? "complete", response.latencyMs);
      if (response.status === "provider-error") throw Error(response.diagnostic);
    }
  }
}
