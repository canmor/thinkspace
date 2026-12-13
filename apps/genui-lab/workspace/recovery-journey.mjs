import { legacyProvider } from "./legacy-provider.mjs";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";
import { design } from "../generation/v2/oracles.mjs";
import { ranking } from "../tests/oracles.mjs";

const [, , out, mode] = process.argv;
const live = mode === "--live";
if (!out || (mode && !live)) throw Error("Supply fresh directory and optional --live");
if (live && !process.env.OPENAI_API_KEY && !process.env.OPENAI_TOKEN) throw Error("Missing credential");
await mkdir(out);
const scratch = await mkdtemp(join(tmpdir(), "thinkspace-recovery-"));
const path = join(scratch,"workspace.sqlite");
const receipt = async name => JSON.parse(await readFile(new URL(
  "../../workspace/evidence/product-experience-01/receipts/first-run"+name+".json", import.meta.url)));
const original = (await receipt("")).requests.at(-1);
const prompt = original.input.providerUserMessages.at(-1).content;
const responses = [original.attempts[0].provider, (await receipt("-retry")).provider,
  (await receipt("-compact")).provider];
const calls = [];
const provider = (messages, configuration) => {
  calls.push({messages, configuration});
  return responses[calls.length-1];
};
const close = server => new Promise(resolve => server.close(resolve));
let server = await serve({path, port:0, provider});
const browser = await chromium.launch();
const page = await browser.newPage({viewport:{width:1280,height:940}});
const origin = "http://127.0.0.1:" + server.address().port;
const db = new DatabaseSync(path, {readOnly:true});
const saved = () => JSON.parse(db.prepare("SELECT document FROM workspace").get().document);
const button = name => page.getByRole("button",{name,exact:true});
const message = page.getByRole("textbox",{name:"Message",exact:true});
const shot = name => page.screenshot({path:join(out,name+".png")});
const events = [];
const start = performance.now();
const elapsed = () => Math.round(performance.now()-start);
async function run(name, action, count, attempts = 1) {
  const begin = elapsed();
  await button(action).click();
  await expect.poll(() => {
    const {requests} = saved(), r = requests.at(-1);
    return requests.length === count && r.attempts.length === attempts &&
      ["succeeded","failed","conflict"].includes(r.status);
  }, {timeout:165000}).toBe(true);
  const r = saved().requests.at(-1);
  events.push({name,begin,end:elapsed(),id:r.id,attempt:r.attempts.at(-1).id,status:r.status});
  console.log(name, r.status, r.attempts.at(-1).diagnostic || "");
  return r;
}
try {
  await page.goto(origin);
  await button("Create workspace").click();
  await message.fill(prompt);
  const first = await run("archived admission","Send message",1);
  await expect(page.getByText("Calculation too complex",{exact:true})).toBeVisible();
  await expect(page.getByText(/No artifact was created/)).toBeVisible();
  await shot("01-admission");
  await message.fill("A separate draft");
  await expect(button("Create revised request")).toBeDisabled();
  const failed = await run("archived truncation","Retry original request",1,2);
  assert.deepEqual(calls[0],calls[1]);
  assert.equal(first.id,failed.id);
  assert.deepEqual(first.input,failed.input);
  assert.notEqual(first.attempts[0].id,failed.attempts[1].id);
  assert.equal(saved().artifacts.length,0);
  await expect(message).toHaveValue("A separate draft");
  await message.fill("");
  await expect(page.getByText("Output cut short",{exact:true})).toBeVisible();
  await expect(button("Save draft again")).toHaveCount(0);
  await shot("02-truncated");
  await button("Create revised request").click();
  const suggestion = await message.inputValue();
  assert.ok(suggestion.startsWith(prompt) && suggestion.length > prompt.length);
  assert.equal(calls.length,2);
  await message.fill(suggestion+" Keep the synthetic label visible above the controls.");
  await message.press("ControlOrMeta+End");
  await shot("03-review");
  await expect.poll(() => Object.values(saved().drafts)[0]?.text).toBe(await message.inputValue());
  if (live) {
    // Replace the recorded adapter with the historical BYOK adapter, preserving SQLite and origin.
    const port = server.address().port;
    await close(server);
    server = await serve({path,port,provider:legacyProvider});
    await page.reload();
    await expect(message).toHaveValue(suggestion+" Keep the synthetic label visible above the controls.");
  }
  const revised = await run(live ? "live revised" : "archived success","Send message",2);
  assert.notEqual(revised.id,first.id);
  assert.deepEqual(saved().requests[0],failed);
  assert.equal(revised.status,"succeeded");
  await expect(page.getByRole("slider")).toHaveCount(3);
  events.at(-1).visible = elapsed();
  const artifact = () => saved().artifacts[0];
  const {units,issues} = design("B03",{items:artifact().projection,state:artifact().state});
  assert.deepEqual(issues,[]);
  const native = units[0].c.binding;
  const index = artifact().projection.filter(x => x.type === "Control").findIndex(x => x.binding === native);
  await page.getByRole("slider").nth(index).fill("80");
  await expect.poll(() => artifact().state[native]).toBe(80);
  const rows = artifact().projection.find(x => x.type === "Table").props.values;
  assert.deepEqual(rows,ranking([80,25,35]).map(({name,score}) => ({label:name,score})));
  await page.locator(".messages table").scrollIntoViewIfNeeded();
  await shot("04-recovered");
  if (live) {
    await button("Open as workspace artifact").click();
    const card = page.getByTestId("rf__node-" + artifact().id);
    await card.getByRole("button",{name:"Open Focus"}).click();
    await button("Refine artifact").click();
    const edit = page.getByRole("textbox",{name:"Refinement request"});
    const before = artifact();
    await edit.fill('Rename the native experience slider label to "Native experience (points)" so the unit is explicit. Leave every calculation, range and default unchanged.');
    const change = await run("live label change","Regenerate artifact",3);
    if (change.status === "failed") {
      assert.deepEqual(artifact(),before);
      await expect(page.getByText(/left the artifact unchanged/)).toBeVisible();
      await shot("05-preserved");
      const focus = page.getByRole("region",{name:"Focus"});
      await focus.getByRole("button",{name:"Create revised request"}).click();
      await expect(edit).toHaveValue(/Rename the native/);
      await edit.fill('Clarify the unit with a separate Text note "Native experience weight is in points". Keep all existing control labels and bindings exactly unchanged. Preserve formulas, ranges, defaults, synthetic label, sorting and empty ranking at zero.');
      const recovered = await run("live revised annotation","Regenerate artifact",4);
      assert.deepEqual(saved().requests[2],change);
      assert.equal(recovered.status,"succeeded");
      assert.equal(artifact().revision,before.revision+1);
      assert.deepEqual(artifact().state,before.state);
      await expect(focus.getByText(/Native experience weight is in points/).first()).toBeVisible();
      events.at(-1).visible = elapsed();
      await shot("06-revision");
    }
  }
} catch (error) {
  await shot("failure");
  throw error;
} finally {
  const {requests,generations,artifacts} = saved();
  await writeFile(join(out,"journey.json"),JSON.stringify({
    chromium:browser.version(),mode:live?"archived first two attempts, then live":"archived",
    events,requests,generations,artifacts
  },null,2)+"\n");
  db.close();
  await browser.close();
  if (server.listening) await close(server);
  await rm(scratch,{recursive:true,force:true});
}
