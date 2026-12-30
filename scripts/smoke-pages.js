import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, join } from "node:path";

const prefix = "/physicians-trail/";
const types = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
};

function practiceServer(directory, files) {
  const allowed = new Set(files);
  return createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    const name = path === prefix ? "index.html" : path.slice(prefix.length);
    if (!path.startsWith(prefix) || !allowed.has(name)) return res.writeHead(404).end();
    try {
      const bytes = await readFile(join(directory, name));
      res.writeHead(200, { "Content-Type": types[extname(name)] ?? "application/octet-stream" });
      res.end(bytes);
    } catch {
      res.writeHead(500).end();
    }
  });
}

async function play(page, url, released) {
  page.setDefaultTimeout(8000);
  const key = name => page.locator('[data-focus-key="' + name + '"]').click();
  const screen = name => page.locator('#game[data-screen="' + name + '"]').waitFor();
  await page.goto(url);
  await key("title-continue");
  for (let i = 0; i < 3; i++) await key("welcome-continue");
  const nickname = page.locator("[data-welcome-nickname]");
  await nickname.fill("Practice Tester");
  await nickname.press("Enter");
  await key("welcome-continue");
  await screen("campaign");
  assert.equal(await page.locator(".waypoint-button").count(), 7);
  assert.equal(await page.locator(".waypoint-button.is-available").count(), released.length);
  const learning = page.locator('[data-focus-key="learning"]');
  assert.equal(await learning.count(), released.length ? 1 : 0);
  if (!released.length) return;

  // Feedback stays outside the save, even after preview and download.
  const saved = () => page.evaluate(async () => {
    const key = "physicians-trail-progress";
    await navigator.locks.request(key, () => {});
    return localStorage.getItem(key);
  });
  const before = await saved();
  await learning.click();
  const weeks = page.locator(".learning-panel > label select option");
  assert.deepEqual(await weeks.evaluateAll(nodes => nodes.map(node => node.value)), released);
  await page.locator(".learning-feedback summary").click();
  await page.locator(".learning-feedback select").first().selectOption({ index: 1 });
  await page.getByRole("button", { name: "Preview feedback" }).click();
  const preview = await page.locator(".feedback-preview pre").textContent();
  const record = JSON.parse(preview);
  assert.deepEqual(Object.keys(record).sort(), ["feedback", "format", "mode", "week"]);
  assert.equal(record.week, Number(released[0].slice(-2)));
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download feedback" }).click();
  const download = await pending;
  assert.equal(await readFile(await download.path(), "utf8"), preview);
  await page.keyboard.press("Escape");
  await page.locator(".learning-panel").waitFor({ state: "detached" });
  assert.equal(await saved(), before);

  await page.locator(".chapter-links summary").click();
  const options = page.locator(".chapter-links option");
  assert.deepEqual(await options.evaluateAll(nodes => nodes.map(node => node.value)), released);
  await key("stop-" + Number(released[0].slice(-2)));
  if (await page.locator('#game[data-screen="intro"]').count()) {
    await page.getByRole("button", { name: "Meet the first patient" }).click();
  }
  await screen("encounter");
  await key("workspace-laboratory");
  await page.waitForFunction(() => {
    const state = JSON.parse(localStorage.getItem("physicians-trail-progress"))?.state;
    return state?.screen === "encounter" && Object.values(state.clinical ?? {}).some(c => c.tab === "laboratory");
  });
  await page.reload();
  await key("title-continue");
  await screen("encounter");
  await page.locator('[data-workspace="laboratory"][aria-current="page"]').waitFor();
}

// Serve the packaged game at its eligible URL entirely through Playwright.
// Hold back just the settings file. No request may reach the public site or PostHog.
async function delayedAnalytics(browser, directory, files) {
  const url = "https://ryanhks.github.io" + prefix;
  const page = await browser.newPage({ reducedMotion: "reduce", serviceWorkers: "block" });
  const errors = [];
  const gate = Promise.withResolvers();
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const target = route.request().url();
    const path = new URL(target).pathname.slice(prefix.length) || "index.html";
    if (!target.startsWith(url) || !files.includes(path)) {
      errors.push("Unexpected request during analytics check");
      return route.abort();
    }
    if (path === "posthog-config.json") {
      await gate.promise;
      return route.fulfill({ json: { enabled: true, region: "us", token: "phc_localbrowsercheckonly" } });
    }
    return route.fulfill({ path: join(directory, path) });
  });
  try {
    await page.clock.install();
    await page.goto(url);
    await page.locator('[data-screen="title"]').waitFor();
    await page.locator('[data-focus-key="nav-settings"]').click();
    const close = page.locator('dialog [data-focus-key="dialog-close"]');
    await close.focus();
    await page.clock.fastForward(4000);
    assert.equal(await page.locator(".analytics-details").count(), 0);
    gate.resolve();
    await page.locator("dialog .analytics-details").waitFor();
    assert.ok(await close.evaluate(node => node === document.activeElement));
    await close.click();
    assert.equal(await page.locator(".analytics-choice").count(), 1);
    await page.getByRole("button", { name: "No thanks" }).click();
    await page.locator('[data-focus-key="nav-notebook"]').click();
    assert.deepEqual(errors, []);
  } finally {
    gate.resolve();
    await page.close();
  }
}

export async function smoke(directory, files) {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const server = practiceServer(directory, files);
  const errors = [];
  let browser;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = "http://127.0.0.1:" + server.address().port + prefix;
    const flags = JSON.parse(await readFile(join(directory, "chapter-release.json")));
    const released = Object.keys(flags).filter(id => flags[id]).sort();
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const page = await browser.newPage({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
    await page.route("**/*", route => {
      const request = route.request().url();
      if (request.startsWith(url)) return route.continue();
      errors.push("Unexpected external request");
      return route.abort();
    });
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (response.status() >= 400) errors.push(response.status() + " " + response.url());
    });
    await play(page, url, released);
    await delayedAnalytics(browser, directory, files);
    assert.deepEqual(errors, []);
    console.log("Packaged game passed the browser smoke test. Open weeks · " + released.length);
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}
