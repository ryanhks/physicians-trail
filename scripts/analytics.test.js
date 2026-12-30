import assert from "node:assert/strict";
import test from "node:test";
import { createAnalytics, loadAnalyticsConfig, validAnalyticsConfig } from "../docs/js/analytics.js";

const url = new URL("https://ryanhks.github.io/physicians-trail/?chapter=week-01&private=never-send");
const settings = { enabled: true, region: "us", token: "phc_testprojectonly123456" };

function fixture() {
  const data = new Map();
  const calls = [];
  const browser = {
    localStorage: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    },
    crypto: globalThis.crypto,
    fetch: async (host, options) => { calls.push({ host, options, event: JSON.parse(options.body) }); },
  };
  const open = (config = settings) => createAnalytics(url, false, config, browser);
  return { data, calls, browser, open };
}

test("disabled build, playtest links, non-production hosts, ranked, arbitrary endpoints and secret keys are excluded", () => {
  assert.equal(createAnalytics(url, null, { ...settings, enabled: false }), null);
  for (const value of ["?playtest=director", "?playtest=", "?playtest=!!", "/other/", "http://localhost/"]) {
    assert.equal(createAnalytics(new URL(value, url), null, settings), null);
  }
  assert.equal(createAnalytics(url, {}, settings), null);
  for (const change of [{ enabled: "true" }, { region: "example.com" }, { token: "phx_0123456789012345678" }]) {
    assert.equal(createAnalytics(url, null, { ...settings, ...change }), null);
  }
});

test("no ID or collection before consent, on decline, after withdrawal across tabs or on reset", () => {
  const { data, calls, open } = fixture();
  const first = open(), second = open();
  assert.equal(first.choice, null);
  first.feature("notebook");
  assert.equal(data.size, 0);
  first.choose(false);
  second.resume("week-01");
  assert.equal(calls.length, 0);
  first.choose(true);
  second.resume("week-01");
  first.feature("codex");
  assert.equal(calls[0].event.distinct_id, calls[1].event.distinct_id);
  assert.equal(calls[0].event.event, "trail_week_resumed");
  second.choose(false);
  first.feature("notebook");
  assert.deepEqual([...data.values()], ["off"]);
  assert.equal(calls.length, 2);
  first.choose(true);
  first.resume("week-02");
  assert.notEqual(calls[0].event.distinct_id, calls[2].event.distinct_id);
  first.transition("RESET");
  second.feature("missed");
  assert.equal(calls.length, 3);
  assert.equal(open().choice, false);
  assert.equal(open({ ...settings, region: "eu" }).choice, null);
});

test("only enumerated milestones and features leave the browser", () => {
  const { calls, open } = fixture();
  const a = open({ ...settings, region: "eu" });
  a.choose(true);
  a.transition("START_EPISODE", null, "week-01", 0, "intro", true);
  a.transition("START_EPISODE", null, "week-02", 0, "intro", false);
  a.transition("CONTINUE_INTRO", null, "week-02", 0, "encounter");
  for (const kind of ["submit", "edit-chart", "stage-observation", "tab", "never-send", "start-teaching", "start-mastery"]) {
    a.transition("CLINICAL", kind, "week-02", 0, "encounter", false, "never-send");
  }
  a.transition("CLINICAL", "complete", "week-02", 0, "final-challenge");
  a.transition("PRACTICE_CHALLENGE", "continue", "week-02", 1, "transition");
  a.transition("CONTINUE_TRANSITION", null, "week-02", 1, "encounter");
  a.transition("PRACTICE_CHALLENGE", "continue", "week-02", 1, "end");
  a.feature("learning");
  a.feature("never-send");
  a.feature("missed");
  a.resume("never-send");
  assert.deepEqual(calls.map(c => c.event.event), [
    "trail_week_resumed", "trail_week_started", "trail_case_started", "trail_walkthrough_started",
    "trail_mastery_started", "trail_final_opened", "trail_case_completed", "trail_case_started",
    "trail_case_completed", "trail_week_completed", "trail_feature_opened",
  ]);
  assert.deepEqual(calls.map(c => c.event.properties.case_slot ?? "-"), ["-", "-", "A", "A", "A", "A", "A", "B", "B", "-", "-"]);
  for (const { host, options, event } of calls) {
    assert.equal(host, "https://eu.i.posthog.com/i/v0/e/");
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
    assert.equal(options.redirect, "error");
    assert.doesNotMatch(options.body, /never-send/);
    assert.deepEqual(Object.keys(event).sort(), ["api_key", "distinct_id", "event", "properties", "timestamp"]);
    assert.equal(event.properties.$geoip_disable, true);
    assert.equal(event.properties.$process_person_profile, false);
    assert.ok(Object.keys(event.properties).every(k =>
      ["week", "case_slot", "feature", "$geoip_disable", "$process_person_profile"].includes(k)));
  }
});

test("storage and network failures do not interrupt play", async () => {
  const { browser, open, calls } = fixture();
  const a = open();
  a.choose(true);
  browser.fetch = async () => { throw Error("blocked"); };
  a.feature("codex");
  await new Promise(resolve => setImmediate(resolve));
  browser.localStorage = null;
  assert.equal(a.choice, false);
  assert.equal(a.choose(true), false);
  a.resume("week-07");
  assert.equal(calls.length, 0);
});

test("only eligible pages request same-origin configuration without URL parameters or referrer", async () => {
  const requests = [];
  const read = async (target, options) => {
    requests.push(target.href);
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.referrerPolicy, "no-referrer");
    return Response.json(settings);
  };
  for (const path of ["?playtest=staff", "?playtest=", "/other/", "https://example.com/physicians-trail/"]) {
    assert.equal(await loadAnalyticsConfig(new URL(path, url), read), null);
  }
  assert.deepEqual(requests, []);
  assert.deepEqual(await loadAnalyticsConfig(url, read), settings);
  assert.deepEqual(await loadAnalyticsConfig(new URL("index.html?chapter=week-03", url), read), settings);
  assert.deepEqual(requests, Array(2).fill("https://ryanhks.github.io/physicians-trail/posthog-config.json"));
});

test("analytics fails closed for missing, blocked, disabled or unsafe configuration", async () => {
  assert.equal(validAnalyticsConfig({ enabled: false }), true);
  assert.equal(await loadAnalyticsConfig(url, async () => Response.json({ enabled: false })), null);
  for (const value of [null, {}, { enabled: false, token: "test" }, { ...settings, token: ["phc_testprojectonly123456"] },
    { ...settings, token: "phs_privateprojectkey" }, { ...settings, extra: "forbidden" }, { ...settings, region: "other" }]) {
    assert.equal(validAnalyticsConfig(value), false);
    assert.equal(await loadAnalyticsConfig(url, async () => Response.json(value)), null);
    assert.equal(createAnalytics(url, null, value), null);
  }
  for (const read of [() => Response.json(settings, { status: 404 }), () => new Response("<html>"),
    () => { throw Error("unavailable"); }]) {
    assert.equal(await loadAnalyticsConfig(url, read), null);
  }
});

test("a four-second configuration load succeeds and the timeout is cleared", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal;
  const pending = loadAnalyticsConfig(url, async (_, options) => {
    signal = options.signal;
    await new Promise(resolve => setTimeout(resolve, 4000));
    return Response.json(settings);
  });
  t.mock.timers.tick(4000);
  assert.equal(signal.aborted, false);
  assert.deepEqual(await pending, settings);
  t.mock.timers.tick(30_000);
  assert.equal(signal.aborted, false);
});

test("a stalled response body is aborted at 30 seconds and leaves analytics off", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal;
  const pending = loadAnalyticsConfig(url, (_, options) => {
    signal = options.signal;
    return {
      ok: true,
      json: () => new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    };
  });
  await Promise.resolve();
  t.mock.timers.tick(29_999);
  assert.equal(signal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(signal.aborted, true);
  assert.equal(await pending, null);
});
