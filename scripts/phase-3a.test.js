import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { labResults } from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { GameEngine, validateContentBundle, validateEpisode } from "../docs/js/engine.js";
import { createStorage, STORAGE_KEY } from "../docs/js/storage.js";

const read = async file => JSON.parse(await readFile(new URL("../docs/content/" + file, import.meta.url)));
const full = await loadPracticeCampaign(read, validateEpisode);

test("all fourteen clinical encounters have a final challenge", () => {
  validateContentBundle(full);
  assert.deepEqual(full.unavailable, []);
  assert.equal(full.episodes.flatMap(e => e.encounters).filter(a => a.clinical.finalChallenge).length, 14);
});

test("hotspot label, option ID and shortcut identify the same site", () => {
  const episode = structuredClone(full.episodes.find(e => e.id === "week-03"));
  const config = episode.encounters[1].clinical;
  const task = config.challenges.find(q => q.interaction === "hotspot");
  const markers = config.specimens.find(s => s.id === task.specimenId).hotspots;
  assert.deepEqual(task.options.map(o => o.id), markers.map(m => m.id));
  assert.deepEqual(task.options.map(o => o.label), ["Site 1", "Site 2", "Site 3", "Site 4"]);
  assert.equal(task.correct, markers[0].id);
  task.options.reverse();
  assert.throws(() => validateEpisode(episode), /shortcut order/);
});

test("only four unclassified reports, explicit flags preserved and delayed tests pending", () => {
  const reports = [];
  let total = 0;
  for (const { encounters } of full.episodes) {
    for (const { clinical: c } of encounters) {
      const progress = { investigated: c.investigations.map(i => i.id), review: {} };
      const rows = labResults(c, progress);
      assert.equal(rows.length, c.tests.length);
      for (const [i, row] of rows.entries()) {
        const t = c.tests[i];
        total++;
        if (row.flag === "Reported") reports.push([t.label, t.value]);
        if (t.requires?.includes("pass:care-principle")) {
          assert.equal(row.flag, "Pending");
          assert.equal(row.result, null);
        } else if (t.flag) assert.equal(row.flag.toLowerCase(), t.flag);
        else if (typeof t.value === "number") {
          const { low, high } = t.reference;
          assert.equal(row.flag, t.value < low ? "Low" : t.value > high ? "High" : "Normal");
        }
      }
    }
  }
  assert.equal(total, 284);
  assert.deepEqual(reports, [
    ["CT report", "Spleen absent"], ["Abdominal radiograph", "Available in Specimens"],
    ["Abdominal CT", "Available in Specimens"], ["MRI", "Available in Specimens"],
  ]);
});

test("a missing chapter parks its save while other chapters remain playable", async () => {
  const partial = await loadPracticeCampaign(async file => {
    if (file === "week-07.json") throw new Error("offline");
    return read(file);
  }, validateEpisode);
  assert.deepEqual(partial.unavailable, [7]);
  const flags = Object.fromEntries(full.episodes.map(e => [e.id, true]));
  const key = "week-07:week-07-patient-b";
  const game = new GameEngine(partial, {
    stateVersion: 1, currentEpisodeId: "week-07", screen: "encounter",
    encounterIndex: 1, clinical: { [key]: { notes: "graft" } },
  }, flags);
  assert(game.canOpenEpisode("week-01"));
  assert(!game.canOpenEpisode("week-07"));
  assert(game.dispatch({ type: "START_EPISODE", episodeId: "week-01" }));
  const restored = new GameEngine(full, structuredClone(game.state), flags);
  assert(restored.dispatch({ type: "START_EPISODE", episodeId: "week-07" }));
  assert.equal(restored.state.encounterIndex, 1);
  assert.equal(restored.clinicalProgress().notes, "graft");
});

test("missing questions cannot silently award completion", async () => {
  const partial = await loadPracticeCampaign(async file => {
    const item = await read(file);
    if (file === "field-challenges.json") delete item["week-03"]["week-03-patient-b"];
    return item;
  }, validateEpisode);
  assert.deepEqual(partial.unavailable, [3]);
  await assert.rejects(loadPracticeCampaign(async file => {
    if (file === "field-challenges.json") throw new Error("offline");
    return read(file);
  }, validateEpisode), /Final Challenges/);
});

function memory() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, val) => data.set(key, val),
    removeItem: key => data.delete(key),
  };
}

test("a stale tab cannot overwrite, reset or resurrect another tab’s progress", async () => {
  const adapter = memory();
  adapter.setItem(STORAGE_KEY, JSON.stringify({ storageVersion: 1, state: { nickname: "Old save" } }));
  const a = createStorage(adapter), b = createStorage(adapter);
  assert.equal(a.load().value.nickname, "Old save");
  b.load();
  assert((await a.save({ notes: "keep" })).ok);
  assert(b.changed());
  assert((await b.save({ notes: "stale" })).conflict);
  assert((await b.clear()).conflict);
  assert.equal(b.load().value.notes, "keep");
  assert((await b.clear()).ok);
  assert((await a.save({ notes: "stale" })).conflict);
  assert.equal(adapter.getItem(STORAGE_KEY), null);
});

test("queued writes snapshot state and check the revision inside the lock", async () => {
  const adapter = memory();
  let queue = Promise.resolve();
  const locks = { request: (key, callback) => (queue = queue.then(callback)) };
  const a = createStorage(adapter, STORAGE_KEY, locks), b = createStorage(adapter, STORAGE_KEY, locks);
  a.load();
  b.load();
  const state = { notes: "first" };
  const one = a.save(state);
  state.notes = "later";
  const two = b.save(state);
  assert((await one).ok);
  assert((await two).conflict);
  assert.equal(b.load().value.notes, "first");
  const playtest = createStorage(adapter, STORAGE_KEY + ":playtest:director", locks);
  assert.equal(playtest.load().value, null);
  assert((await playtest.save(state)).ok);
  assert(!a.changed());
});
