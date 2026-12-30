import assert from "node:assert/strict";
import { readFile, rm, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { GameAudio } from "../docs/js/audio.js";
import { assessments, encounterKey } from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { GameEngine, validateEpisode } from "../docs/js/engine.js";
import { missedQuestions } from "../docs/js/missed-review.js";
import { lockPracticeChallenge } from "../docs/js/profile.js";
import { loadRankedConfig } from "../docs/js/ranked-client.js";
import { createInitialState } from "../docs/js/state.js";
import { buildPractice, checkFinals } from "./practice-pages.js";

const docs = fileURLToPath(new URL("../docs/", import.meta.url));
const read = async path => JSON.parse(await readFile(join(docs, path)));
const content = name => read("content/" + name);
const campaign = await loadPracticeCampaign(content, validateEpisode);
const flags = Object.fromEntries(campaign.episodes.map(e => [e.id, true]));
const legacy = "placeholder-challenge";

test("every previously locked answer stays locked through reload and replay", () => {
  let cases = 0;
  let choices = 0;
  for (const episode of campaign.episodes.slice(1)) {
    for (const [index, encounter] of episode.encounters.entries()) {
      cases++;
      const config = encounter.clinical;
      const key = encounterKey(episode.id, encounter.id);
      const final = config.finalChallenge;
      const review = Object.fromEntries(assessments(config).map(q => [q.id, { response: q.correct }]));
      for (const { id: answer } of final.choices) {
        choices++;
        const expected = lockPracticeChallenge(config, answer);
        const original = {
          ...createInitialState(), currentEpisodeId: episode.id, encounterIndex: index, screen: "final-challenge",
          clinical: { [key]: { review, finalChallenge: { id: legacy, answer, xp: 999, correct: !expected.correct } } },
        };
        const game = new GameEngine(campaign, original, flags);
        assert.equal(original.clinical[key].finalChallenge.id, legacy);
        assert.deepEqual(game.clinicalProgress().finalChallenge, expected);
        assert.equal(game.dispatch({ type: "PRACTICE_CHALLENGE", kind: "lock", answer: final.correct }), false);
        assert.ok(game.dispatch({ type: "PRACTICE_CHALLENGE", kind: "continue" }));
        const restored = new GameEngine(campaign, JSON.parse(JSON.stringify(game.state)), flags);
        assert.deepEqual(restored.state.clinical[key].finalChallenge, expected);
        const misses = missedQuestions(restored).filter(item => item.kind === "Final Challenge");
        assert.deepEqual(misses.map(item => item.task.id), expected.correct ? [] : [final.id]);
        restored.dispatch({ type: "OPEN_CAMPAIGN" });
        assert.ok(restored.dispatch({ type: "START_EPISODE", episodeId: episode.id }));
        assert.deepEqual(restored.state.clinical[key].finalChallenge, expected);
      }
    }
  }
  assert.equal(cases, 12);
  assert.equal(choices, 48);
});

test("an unavailable week retains legacy data until it can be restored", async () => {
  const episode = campaign.episodes[6];
  const encounter = episode.encounters[1];
  const key = encounterKey(episode.id, encounter.id);
  const answer = encounter.clinical.finalChallenge.correct;
  const saved = { ...createInitialState(), clinical: { [key]: { finalChallenge: { id: legacy, answer } } } };
  const partial = await loadPracticeCampaign(async file => {
    if (file === "week-07.json") throw new Error("offline");
    return content(file);
  }, validateEpisode);
  const offline = new GameEngine(partial, saved, flags);
  assert.deepEqual(offline.state.clinical, saved.clinical);
  const restored = new GameEngine(campaign, offline.state, flags);
  assert.deepEqual(restored.state.clinical[key].finalChallenge, lockPracticeChallenge(encounter.clinical, answer));
});

test("legacy IDs cannot lock Week 1, unrelated questions or invalid choices", () => {
  const changed = structuredClone(campaign);
  changed.episodes[1].encounters[0].clinical.finalChallenge.id = "replacement-question";
  for (const [week, answer] of [[0, "younger-cells"], [1, "link-evidence"], [2, "unknown-choice"]]) {
    const episode = changed.episodes[week];
    const key = encounterKey(episode.id, episode.encounters[0].id);
    const saved = { ...createInitialState(), clinical: { [key]: { finalChallenge: { id: legacy, answer } } } };
    assert.equal(new GameEngine(changed, saved, flags).state.clinical[key].finalChallenge, undefined);
  }
});

test("duplicate, retired and orphaned Final Challenge entries fail the release check", () => {
  const copy = structuredClone(campaign);
  const book = Object.fromEntries(copy.episodes.map(e =>
    [e.id, Object.fromEntries(e.encounters.map(c => [c.id, c.clinical.finalChallenge]))]));
  checkFinals(copy, book);
  const first = copy.episodes[0].encounters[0].clinical.finalChallenge;
  first.id = legacy;
  assert.throws(() => checkFinals(copy, book), /Invalid or reused/);
  first.id = copy.episodes[1].encounters[0].clinical.finalChallenge.id;
  assert.throws(() => checkFinals(copy, book), /Invalid or reused/);
  book["week-01"].extra = first;
  assert.throws(() => checkFinals(copy, book), /Unexpected or missing/);
});

test("a saved mute choice survives a return visit", () => {
  const settings = new Map();
  const storage = { getItem: key => settings.get(key), setItem: (key, value) => settings.set(key, value) };
  const open = () => new GameAudio("https://example.org/manifest.json", { storage });
  const audio = open();
  audio.toggleMute();
  const returning = open();
  returning.activate();
  assert.equal(returning.muted, true);
  assert.equal(returning.canPlay, false);
  returning.toggleMute();
  assert.equal(open().muted, false);
});

test("map and encounter music share a cached clip, with public ranking off", async () => {
  const audio = new GameAudio("https://example.org/assets/audio/manifest.json", {
    storage: null, createAudio: () => ({ addEventListener() {} }),
  });
  audio.configure(await read("assets/audio/manifest.json"));
  const map = audio.getClip("music", "island-map");
  assert.ok(map);
  assert.equal(audio.getClip("music", "clinical-encounter"), map);
  assert.equal(audio.clips.size, 1);
  const config = await read("ranked-config.json");
  assert.deepEqual(config, { enabled: false });
  assert.equal(await loadRankedConfig("ranked-config.json", async () => Response.json(config)), null);
});

test("builds reproduce every byte and reject stray files, ranked credentials and missing audio", async t => {
  const first = await buildPractice(docs);
  const clean = output => t.after(() => rm(output.directory, { recursive: true, force: true }));
  clean(first);
  const second = await buildPractice(first.directory);
  clean(second);
  assert.deepEqual(first.files, second.files);
  for (const file of second.files) {
    assert.ok((await readFile(join(second.directory, file))).equals(await readFile(join(docs, file))), file);
  }
  const stray = join(first.directory, "unexpected.txt");
  await writeFile(stray, "test");
  await assert.rejects(buildPractice(first.directory), /Unexpected practice file/);
  await unlink(stray);
  const analytics = join(first.directory, "posthog-config.json");
  await writeFile(analytics, JSON.stringify({ enabled: true, region: "us", token: "phx_personalkeyplaceholder" }));
  await assert.rejects(buildPractice(first.directory), /Invalid public analytics/);
  await writeFile(analytics, JSON.stringify({ enabled: false }));
  const config = join(first.directory, "ranked-config.json");
  await writeFile(config, JSON.stringify({ enabled: false, publishableKey: "test" }));
  await assert.rejects(buildPractice(first.directory), /Public practice requires/);
  await writeFile(config, JSON.stringify({ enabled: false }));
  await unlink(join(first.directory, "assets/audio/music/clinical-encounter.mp3"));
  await assert.rejects(buildPractice(first.directory), /Missing practice file.*clinical-encounter.mp3/);
});
