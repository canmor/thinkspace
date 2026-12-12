// Visual regression tour of the production shell. No credentials or personal workspace.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { serve } from "../../workspace/server.mjs";

const out = process.argv[2];
await mkdir(out, { mode: 0o700 });
const fixture = id => readFile(new URL("../fixtures/" + id + ".oui", import.meta.url), "utf8");
const [diagram, weights, baggage] = await Promise.all(["B02", "B03", "B04"].map(fixture));
let heldSave = false;
const releaseSave = Promise.withResolvers();
const gate = Promise.withResolvers();
const server = await serve({
  path: join(out, "private.sqlite"), port: 0,
  provider: async messages => {
    const prompt = messages.at(-1).content;
    if (prompt.includes("risks")) throw Error("Controlled failure");
    if (prompt.includes("prototype")) await gate.promise;
    const source = prompt.includes("weights") ? weights : prompt.includes("baggage") ? baggage :
      prompt.includes("boundaries") ? diagram : null;
    const blocks = source
      ? [{type:"ui", source, state:[]}]
      : [{type:"text", text:"Start with a small prototype of the offline editor. Measure launch time and memory use on the oldest laptop you support."}];
    return { raw: JSON.stringify({ version:"2b1", blocks }) };
  },
});
const browser = await chromium.launch();
const report = { browser: browser.version(), errors: [], shots: {} };
const page = await browser.newPage({ viewport: {width: 1440, height: 960}, hasTouch: true });
const button = (name, scope = page) => scope.getByRole("button", {name, exact:true});
const card = page.locator(".topic-card.is-selected");
const editor = card.getByRole("textbox", {name:"Message", exact:true});
const resize = (width, height) => page.setViewportSize({ width, height });
page.on("pageerror", e => report.errors.push(e.message));
page.setDefaultTimeout(5500);
async function shot(name) {
  await page.waitForTimeout(300);
  report.shots[name] = await page.evaluate(() => {
    const overflow = [...document.querySelectorAll("header,.workspace-tools,.node-content,.messages,.focus,.composer,.sidebar,dialog,.matches,.landing,.statusbar,.stack")]
      .filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
      .map(e => e.className || e.tagName);
    if (document.documentElement.scrollWidth > innerWidth) overflow.push("page");
    // At the native layout size. React Flow deliberately scales the whole canvas on zoom.
    const controls = [...document.querySelectorAll("button, input, textarea, select, summary")]
      .filter(e => e.checkVisibility({ visibilityProperty: true }) && e.offsetWidth && e.offsetHeight && !e.disabled);
    const problems = [];
    for (const e of controls) {
      const label = e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.innerText || e.title;
      if (!label?.trim()) problems.push("Unnamed " + e.outerHTML.slice(0, 100));
      if (Math.min(e.offsetHeight, e.offsetWidth) < 24) problems.push("Small " + label?.trim());
    }
    // Screen solid CSS text pairs. SVG, rasterization and translucent layers need visual review.
    function luminance(color) {
      const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
      if (!channels) return null;
      const [r, g, b] = channels.slice(1).map(n => n / 255)
        .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      return r * .2126 + g * .7152 + b * .0722;
    }
    let minContrast = Infinity;
    for (const e of document.querySelectorAll("#root *")) {
      if (!(e instanceof HTMLElement) || !e.checkVisibility({visibilityProperty:true, opacityProperty:true}) ||
          e.closest(":disabled, .visually-hidden, [aria-hidden=true], .react-flow__aria-live") ||
          ![...e.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim())) continue;
      let bg = null;
      for (let node = e; node && bg === null; node = node.parentElement)
        bg = luminance(getComputedStyle(node).backgroundColor);
      const fg = luminance(getComputedStyle(e).color);
      if (bg === null || fg === null) continue;
      const ratio = (Math.max(fg,bg) + .05) / (Math.min(fg,bg) + .05);
      minContrast = Math.min(minContrast, ratio);
      if (ratio < 4.5) problems.push("Contrast " + e.tagName + " " + e.innerText.slice(0, 28));
    }
    return {width: innerWidth, height: innerHeight, controls: controls.length,
      minContrast: Number(minContrast.toFixed(2)), overflow, problems};
  });
  await page.screenshot({path:join(out, name + ".png")});
}
try {
  await page.goto("http://127.0.0.1:" + server.address().port);
  await shot("start");
  await page.getByLabel("First question").fill("How can we make an offline notebook feel fast?");
  await button("↑ Start thinking").hover();
  await shot("ready");
  await page.getByLabel("First question").fill("");
  await resize(375, 812);
  await shot("phone-start");
  await page.getByLabel("Workspace name").fill("Offline notebook");
  await button("Create workspace").tap();
  await expect(editor).toBeVisible();
  await shot("phone-empty");
  await expect(editor).toBeInViewport({ratio: 1});
  await editor.fill("What should we prototype first?");
  await editor.press("Control+Enter");
  await expect(card.getByText("Waiting for reply")).toBeVisible();
  await shot("phone-wait");
  gate.resolve();
  await expect(button("Branch here")).toBeVisible();
  await shot("phone-answer");
  await expect(button("Send message",card)).toBeInViewport({ratio: 1});
  await expect(card).toBeInViewport({ratio: 0.99});
  await button("Open Focus", card).tap();
  await expect(page.locator(".focus")).toBeFocused();
  await shot("phone-focus");
  await expect(page.locator(".focus textarea")).toBeInViewport({ratio: 1});
  await button("Close Focus", page.locator(".focus")).tap();
  await resize(1024, 740);
  await button("Writing to Exploration").click();
  await shot("laptop-answer");
  await page.emulateMedia({reducedMotion: "reduce"});
  await resize(320, 640);
  await shot("resized");
  await expect(card).toBeInViewport({ratio: 0.99});
  await resize(667, 375);
  await shot("landscape");
  await expect(card).toBeInViewport({ratio: 0.99});
  await button("Latest ↓",card).click();
  await expect(card.locator("article.assistant p")).toBeInViewport({ratio: .99});
  await button("Writing to Exploration").click();
  await expect(editor).toBeFocused();
  await expect(button("Send message",card)).toBeInViewport({ratio: .99});
  await shot("landscape-write");
  await button("Open Focus",card).tap();
  await shot("landscape-focus");
  await page.keyboard.press("Escape");
  await expect(button("Focus")).toBeFocused();
  await resize(1024, 740);
  await page.emulateMedia({reducedMotion: "no-preference"});
  await button("Workspace sidebar").click();
  await shot("sidebar");
  await button("Workspace sidebar").click();
  await editor.fill("Compare the three alternatives using adjustable weights.");
  await button("Send message",card).click();
  await expect(card.getByRole("slider").first()).toBeVisible();
  await shot("laptop-inline");
  await expect(card.locator(".stack table")).toBeInViewport({ratio: 0.99});
  await button("Open as workspace artifact").click();
  await expect(card.getByRole("slider").first()).toBeVisible();
  await resize(1440,960);
  await button("Fit View").click();
  await shot("pair");
  await expect(page.locator(".messages .stack table")).toBeInViewport({ratio: 0.99});
  await button("Attach to current request", card).click();
  await expect(page.locator(".attachments li")).toHaveCount(1);
  await card.getByRole("slider", {name:"Native experience", exact:true}).fill("80");
  await expect(page.locator(".changed")).toBeVisible();
  await shot("changed");
  const comparison = page.getByRole("table", {name:"Captured and live values"});
  const row = comparison.getByRole("row").filter({ hasText: "Native experience" });
  assert.deepEqual(await row.getByRole("cell").allInnerTexts(), ["40", "80"]);
  await expect(row).toBeInViewport({ratio: 0.99});
  await button("All links").click();
  await expect(button("All links")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("searchbox");
  await search.fill("Native");
  await shot("search");
  await search.press("ArrowDown");
  await expect(page.locator(".matches button").first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
  await search.fill("Missing");
  await shot("no-matches");
  await page.keyboard.press("Escape");
  await button("Writing to Exploration").click();
  await button("Update to current").click();
  await expect(comparison).toHaveCount(0);
  await expect(card.locator(".attachments")).toContainText("Native experience 80");
  await button("Remove attachment").click();
  await button("Preview full path").click();
  await shot("preview");
  await page.keyboard.press("Escape");
  await editor.fill("What are the biggest technical risks?");
  await button("Send message", card).click();
  await expect(card.locator(".failure")).toBeVisible();
  await shot("failure");
  await button("Open Focus",card).click();
  await shot("focus-failure");
  await button("Close Focus",page.locator(".focus")).click();
  await resize(768, 1024);
  await button("Writing to Exploration").click();
  await shot("tablet");
  await resize(320, 640);
  await button("Writing to Exploration").click();
  await shot("small");
  await page.keyboard.press("Control+k");
  await shot("small-search");
  await page.keyboard.press("Escape");
  await button("Open Focus", card).tap();
  const focus = page.locator(".focus");
  await expect(button("Close Focus",focus)).toBeInViewport();
  const art = page.getByLabel("Locate object").locator("option").filter({hasText:"Interactive artifact"});
  await page.getByLabel("Locate object").selectOption(await art.getAttribute("value"));
  await expect(focus).toHaveCount(0);
  await expect(card.getByRole("slider").first()).toBeInViewport();
  await shot("small-artifact");
  await resize(430, 900);
  await button("Writing to Exploration").click();
  await button("Preview full path").click();
  await shot("phone-preview");
  await expect(button("Attach to current request",page.getByRole("dialog"))).toBeInViewport({ratio: 1});
  await page.keyboard.press("Escape");
  await button("Workspace sidebar").click();
  const longName = "设计研究 · " + "LongWorkspaceTitle".repeat(6);
  await page.getByLabel("Workspace name").fill(longName);
  await button("Create workspace").click();
  await expect(page.getByRole("heading",{name:longName})).toBeVisible();
  await editor.fill("How should I plan an offline notebook?");
  await editor.press("Control+Enter");
  await expect(button("Branch here",card)).toBeVisible();
  await button("Branch here",card).click();
  await expect(button("Cancel fork draft",card)).toBeVisible();
  await editor.fill("这是中文草稿。" + "VeryLongUnbrokenWord".repeat(12));
  await shot("phone-fork");
  await button("Cancel fork draft",card).click();
  await expect(button("Branch here",card)).toBeVisible();
  await resize(1280, 800);
  await button("Writing to Exploration").click();
  await page.keyboard.press("Control+k");
  await shot("long-search");
  await search.fill("offline notebook");
  await search.press("Enter");
  await expect(page.getByRole("heading",{name:"Offline notebook",exact:true})).toBeVisible();
  await button("Writing to Exploration").click();
  await button("Open Focus",card).click();
  await button("Create revised request",focus).click();
  await expect(focus.locator("textarea")).toBeFocused();
  await shot("revised");
  await page.keyboard.press("Escape");
  await expect(button("Focus")).toBeFocused();

  await button("＋ Topic").click();
  await expect(card.locator(".node-heading")).toContainText("Topic 2");
  const failSave = async route => {
    if (route.request().postDataJSON().op !== "save") return route.continue();
    heldSave = true;
    await releaseSave.promise;
    await route.fulfill({status: 400, json: {error: "Draft could not be saved."}});
  };
  await page.route("**/api", failSave);
  await editor.fill("Compare the baggage policies.");
  await expect.poll(() => heldSave).toBe(true);
  await shot("saving");
  await expect(button("Save draft again",card)).toHaveCount(0);
  await expect(card.locator(".send-hint")).toBeVisible();
  releaseSave.resolve();
  await expect(button("Save draft again",card)).toBeVisible();
  await shot("retry");
  await page.unroute("**/api", failSave);
  await button("Save draft again",card).click();
  await expect(page.locator(".workspace-error")).toHaveCount(0);
  await editor.press("Control+Enter");
  await expect(card.getByLabel("Fare")).toBeVisible();
  await button("Open Focus",card).click();
  await focus.getByLabel("Fare").selectOption("1");
  await expect(focus.locator('[data-metric="Allowance (kg)"]')).toHaveText("32");
  await focus.getByRole("slider", {name:"Weight (kg)", exact:true}).fill("37");
  await expect(focus.locator('[data-metric="Fee ($)"]')).toHaveText("75");
  await shot("choices");
  await button("Close Focus",focus).click();
  await editor.fill("Diagram the responsibility boundaries.");
  await editor.press("Control+Enter");
  const graphic = card.getByRole("img", {name: "Responsibility boundaries"});
  await expect(graphic.locator("path")).not.toHaveCSS("stroke", "none");
  await shot("graphic");
  await button("Fit View").click();
  await expect(button("Select for composition: Exploration")).toBeInViewport({ratio: 1});
  await button("Select for composition: Topic 2").click();
  await button("Select for composition: Exploration").click();
  await button("Fit View").click();
  await shot("selection");
  await button("Create discussion with selected sources").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await shot("discussion");
  await resize(375,812);
  await shot("phone-discussion");
  await expect(button("Create discussion",page.getByRole("dialog"))).toBeInViewport({ratio:1});
  await page.keyboard.press("Escape");
  assert.deepEqual(report.errors, []);
  for (const [name, shot] of Object.entries(report.shots)) {
    assert.deepEqual(shot.overflow, [], name);
    assert.deepEqual(shot.problems, [], name);
  }
} finally {
  releaseSave.resolve();
  gate.resolve();
  await writeFile(join(out,"visual.json"), JSON.stringify(report,null,2) + "\n");
  await browser.close();
  server.close();
}
