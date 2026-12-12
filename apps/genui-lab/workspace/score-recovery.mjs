import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { preview } from "vite";
import { chromium } from "@playwright/test";
import { replay } from "../generation/browser.mjs";
import { design } from "../generation/v2/oracles.mjs";
import { ranking } from "../tests/oracles.mjs";

const [directory, output] = process.argv.slice(2);
if (!output) throw Error("Supply raw input directory and output JSON path");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const server = await preview({preview:{host:"127.0.0.1",port:0}});
const url = new URL("replay.html", server.resolvedUrls.local[0]).href;
const browser = await chromium.launch();
const page = await browser.newPage();
page.setDefaultTimeout(3500);

async function verify(task, frame, result) {
  const { issues, units, cases, roles } = design(task, frame);
  assert.deepEqual(issues, []);
  const controls = frame.items.filter(x => x.type === "Control");
  if (task === "B03") {
    assert.ok(controls.every(c => c.props.max === 100));
    for (const inputs of [[100,0,0],[0,100,0],[0,0,100],[100,100,100],[50,0,100],[99,1,73]])
      cases.push({inputs, ranking:ranking(inputs)});
  }
  result.required = cases.length;
  result.samples = [];
  const surface = page.locator(".stack");
  const state = {...frame.state};
  for (const sample of cases) {
    for (const [i, value] of sample.inputs.entries()) {
      const {c} = units[i];
      if (state[c.binding] === value) continue;
      const field = surface.locator("label").nth(controls.indexOf(c)).locator("input,select");
      if (c.props.choices.length) await field.selectOption(String(value));
      else await field.fill(String(value));
      await page.waitForFunction(([key, n]) => {
        const r = JSON.parse(document.querySelector("#result").textContent);
        return r.status !== "accepted" || r.frame.state[key] === n;
      }, [c.binding, value]);
      state[c.binding] = value;
    }
    const current = JSON.parse(await page.locator("#result").textContent());
    if (current.status !== "accepted") throw Error(current.diagnostic);
    assert.deepEqual(current.frame.state, state);
    const items = current.frame.items;
    const observation = { ...sample };
    result.samples.push(observation);
    if (sample.ranking) {
      const rows = items.find(x => x.type === "Table")?.props.values;
      observation.actual = rows;
      assert.equal(rows?.length, sample.ranking.length);
      assert.equal(new Set(rows.map(x => x.label)).size, rows.length);
      const visible = await surface.locator("td").allTextContents();
      if (!rows.length) assert.match(await surface.innerText(), /No ranking/);
      for (const [i, row] of rows.entries()) {
        const ref = sample.ranking.find(r => r.name === row.label);
        assert.ok(ref && Math.abs(ref.score - row.score) < 1e-9);
        assert.ok(!i || rows[i-1].score >= row.score);
        assert.equal(visible[i], ref.score.toFixed(2));
      }
    } else {
      const metrics = items.filter(x => x.type === "Metric");
      const visible = await surface.locator("[data-metric]").allTextContents();
      if (task === "T11" && items.some(x => x.type === "Graphic" && /one dot per cell/i.test(x.props.label))) {
        // This pilot candidate additionally claims one dot per cell.
        const dots = await surface.locator("svg circle").evaluateAll(nodes =>
          nodes.filter(node => Number(node.getAttribute("r")) > 0).length);
        observation.dots = dots;
        assert.equal(dots, sample.outputs[0]);
      }
      observation.actual = roles.map(rx => {
        const index = metrics.findIndex(m => rx.test(m.props.label));
        assert.ok(index >= 0);
        assert.equal(visible[index], String(metrics[index].props.value));
        return metrics[index].props.value;
      });
      assert.deepEqual(observation.actual, sample.outputs);
    }
  }
  result.numeric = true;
  if (task === "B03") assert.match(await page.locator("main").innerText(), /synthetic/i);
  if (task === "T11") assert.match(await surface.innerText(), /litre|liter|\bL\b/i);
  if (task === "T12") assert.match(await surface.innerText(), /credits/i);
  result.semantic = true;
}

async function evaluate(id, task, response) {
  const {latencyMs, usage, raw, diagnostic, status} = response;
  const row = {id, latencyMs, usage, generated:false, admitted:false, numeric:false, semantic:false,
    delivered:false, retries:0, usableMs:null};
  if (!raw) return {...row, failure:status === "truncated" ? "truncation" : "provider", diagnostic};
  const start = performance.now();
  const r = await replay(page, "oui", raw, url, "structured");
  row.generated = Boolean(r.transport && r.status !== "text");
  if (r.status !== "accepted") return {...row,
    failure:r.status === "text" ? "semantic" : r.status === "runtime-error" ? "evaluation/render" :
      r.transport ? "admission" : "envelope", diagnostic:r.diagnostic || "Missing interactive block"};
  row.admitted = true;
  const elapsed = Math.round(performance.now() - start);
  try {
    await verify(task, r.frame, row);
    row.delivered = true;
    row.usableMs = latencyMs + elapsed;
  } catch (error) {
    row.failure = error instanceof assert.AssertionError ? "semantic" : "evaluation/render";
    row.diagnostic = error.message.slice(0,500);
  }
  return row;
}

try {
  const rows = [];
  for (const file of (await readdir(directory)).sort()) {
    const {task,response} = await read(join(directory,file));
    const row = await evaluate(file.slice(0,-5),task,response);
    rows.push(row);
    console.log(row.id, row.failure || "pass", row.diagnostic || "");
  }
  const historical = [];
  for (const name of ["first-run","first-run-retry","first-run-compact"]) {
    const receipt = await read(new URL("../../workspace/evidence/product-experience-01/receipts/"+name+".json",import.meta.url));
    const provider = receipt.requests?.at(-1).attempts.at(-1).provider ?? receipt.provider;
    historical.push(await evaluate(name,"B03",provider));
  }
  await writeFile(output, JSON.stringify({chromium:browser.version(),rows,historical},null,2)+"\n");
} finally {
  await browser.close();
  await server.close();
}
