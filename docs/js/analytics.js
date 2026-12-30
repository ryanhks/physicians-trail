import { CHAPTER_IDS } from "./chapter-release.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function productionPage(url) {
  return url.origin === "https://ryanhks.github.io" &&
    ["/physicians-trail/", "/physicians-trail/index.html"].includes(url.pathname) &&
    !url.searchParams.has("playtest");
}

// The release check and browser accept only the same public settings.
export function validAnalyticsConfig(value) {
  if (value?.enabled === false) return Object.keys(value).length === 1;
  return value?.enabled === true && Object.keys(value).length === 3 &&
    ["us", "eu"].includes(value.region) && typeof value.token === "string" &&
    /^phc_[a-zA-Z0-9_-]{16,}$/.test(value.token);
}

export async function loadAnalyticsConfig(url, fetcher = fetch) {
  if (!productionPage(url)) return null;
  let timer;
  try {
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), 30_000);
    const response = await fetcher(new URL("posthog-config.json", url), {
      cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const config = await response.json();
    return !controller.signal.aborted && validAnalyticsConfig(config) && config.enabled ? config : null;
  } catch {
    // A blocked, timed out or malformed config must leave the game playable.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function createAnalytics(url, ranked, settings, browser = globalThis) {
  if (ranked || !productionPage(url) || !validAnalyticsConfig(settings) || !settings.enabled) return null;
  const { region, token } = settings;

  // Changes to the data collected require a new opt-in.
  const key = "physicians-trail-analytics-v1:" + region + ":" + token;
  let blocked = false;
  function preference() {
    if (blocked) return "off";
    try {
      const value = browser.localStorage.getItem(key);
      return uuid.test(value) ? value : value === "off" ? "off" : null;
    } catch { return "off"; }
  }

  function choose(allow) {
    blocked = true;
    try {
      // Remove the old identifier even if writing the opt-out fails.
      browser.localStorage.removeItem(key);
      browser.localStorage.setItem(key, allow === true ? browser.crypto.randomUUID() : "off");
      blocked = false;
      return true;
    } catch { return false; }
  }

  // No SDK, event queue, page tracking, arbitrary properties or access to saved game data.
  async function send(event, fields) {
    const id = preference();
    if (!uuid.test(id)) return;
    try {
      await browser.fetch("https://" + region + ".i.posthog.com/i/v0/e/", {
        method: "POST", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: token, distinct_id: id, event, timestamp: new Date().toISOString(),
          properties: { $process_person_profile: false, $geoip_disable: true, ...fields },
        }),
      });
    } catch { /* Blocked or unavailable analytics must never interrupt play. */ }
  }

  function resume(id) {
    const week = CHAPTER_IDS.indexOf(id) + 1;
    if (week) void send("trail_week_resumed", { week });
  }

  function feature(name) {
    if (["notebook", "codex", "missed", "laboratory", "specimens"].includes(name)) {
      void send("trail_feature_opened", { feature: name });
    }
  }

  // Called after a successful transition. A case ends after leaving the final challenge.
  function transition(type, kind, id, index, screen, resumed, tab) {
    if (type === "RESET") return choose(false);
    const week = CHAPTER_IDS.indexOf(id) + 1;
    if (!week || ![0, 1].includes(index)) return;
    const slot = { week, case_slot: index === 0 ? "A" : "B" };
    if (type === "START_EPISODE") {
      if (resumed) return resume(id);
      void send("trail_week_started", { week });
      if (screen === "encounter") void send("trail_case_started", slot);
    } else if (type === "CONTINUE_INTRO" || type === "CONTINUE_TRANSITION") {
      void send("trail_case_started", slot);
    } else if (type === "CLINICAL") {
      if (kind === "tab" && ["laboratory", "specimens"].includes(tab)) feature(tab);
      if (kind === "observe-smear" || kind === "start-teaching") void send("trail_walkthrough_started", slot);
      if (kind === "start-mastery") void send("trail_mastery_started", slot);
      if (kind === "complete" && screen === "final-challenge") void send("trail_final_opened", slot);
    } else if (type === "PRACTICE_CHALLENGE" && kind === "continue") {
      // advanceEncounter has already moved the index to B at the transition.
      if (screen === "transition") void send("trail_case_completed", { week, case_slot: "A" });
      if (screen === "end") {
        void send("trail_case_completed", slot);
        void send("trail_week_completed", { week });
      }
    }
  }

  return {
    get choice() {
      const value = preference();
      return value === null ? null : value !== "off";
    },
    choose, transition, resume, feature,
  };
}
