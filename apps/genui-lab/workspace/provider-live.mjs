// Optional, consent-driven local SIWC smoke test. No default workspace,
// default account store, browser profile, screenshots or raw response logs.
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";
import { providers } from "../../workspace/providers.mjs";
import { openVault } from "../../workspace/vault.mjs";

if (process.argv[2] !== "--live")
  throw Error("Requires --live and manual OpenAI consent. Up to three plan requests.");
const dir = mkdtempSync(join(tmpdir(), "thinkspace-plan-test-"));
const path = join(dir, "private.sqlite");
let count = 0;
const accounts = providers(
  openVault(join(dir, "runtime"), () => randomBytes(32)),
  async (url, options) => {
    if (url === "https://api.openai.com/v1/responses" && ++count > 3) throw Error("Test request limit");
    return fetch(url, options);
  },
);
const server = await serve({ accounts, path, port: 0 });
const origin = "http://127.0.0.1:" + server.address().port;
const db = new DatabaseSync(path, { readOnly: true });
const read = () => JSON.parse(db.prepare("SELECT document FROM workspace LIMIT 1").get()?.document || "null");
let browser,
  stage = "authorization";
console.log(
  "In your browser, sign in with ChatGPT and verify one model. Leave the first question blank.",
  origin,
);
try {
  const deadline = Date.now() + 15 * 60_000;
  while (!accounts.view().active && Date.now() < deadline) await delay(700);
  const active = accounts.view().accounts.find((a) => a.id === accounts.view().active);
  if (!active?.plan || count !== 1 || read()) throw Error();
  console.log("Verified plan model", active.usage);
  stage = "browser";
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  await page.goto(origin);
  await expect(page.getByText(/Using ChatGPT plan/)).toBeVisible();
  async function check(index) {
    await expect
      .poll(() => read()?.requests[index]?.status, { timeout: 165000 })
      .toMatch(/succeeded|failed|conflict/);
    const w = read(),
      request = w.requests[index],
      generation = w.generations.at(-1);
    console.log(
      stage,
      request.status,
      generation?.status,
      request.attempts.at(-1)?.category,
      generation?.usage,
    );
    if (
      request.status !== "succeeded" ||
      request.attempts.length !== 1 ||
      request.input.configuration.registration !== active.id ||
      request.input.model !== active.model
    )
      throw Error();
  }
  stage = "text";
  await page
    .getByLabel("First question")
    .fill("Suggest one short opening activity for a two-hour design workshop. One sentence, text only.");
  await page.getByRole("button", { name: "↑ Start thinking", exact: true }).click();
  await check(0);
  if (read().artifacts.length) throw Error();
  stage = "artifact";
  await page
    .getByLabel("Message", { exact: true })
    .fill(
      "Create a small interactive workshop planner. Return one UI block. Use a single integer slider binding minutes named Discussion minutes, range 0 to 100, initially 40. Show a Metric for remaining minutes equal to 120 minus the slider. No table or other controls.",
    );
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await check(1);
  stage = "state";
  const slider = page.getByRole("slider");
  await expect(slider).toHaveValue("40");
  await slider.fill("67");
  await expect
    .poll(() => read().artifacts[0]?.projection.find((p) => p.type === "Metric")?.props.value)
    .toBe(53);
  await page.reload();
  await expect(slider).toHaveValue("67");
  console.log("PASS: admitted interactive response, 40 → 67, metric 53, restored after reload");
} catch {
  console.log("Stopped at", stage, "without automatic retry.");
  process.exitCode = 1;
} finally {
  for (const account of accounts.view().accounts) {
    const result = await accounts.action({ action: "logout", id: account.id });
    console.log("Session ended.", result.notice);
  }
  await browser?.close();
  db.close();
  server.close();
}
