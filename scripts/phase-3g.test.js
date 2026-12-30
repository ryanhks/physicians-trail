import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assessments, encounterKey } from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { GameEngine, validateEpisode } from "../docs/js/engine.js";
import { attempted, feedbackRecord, learningWeeks } from "../docs/js/evaluation.js";
import { createInitialState } from "../docs/js/state.js";
import { reportFromFolder, summarizeFeedback, validFeedback } from "./feedback-report.js";

const read = async name => JSON.parse(await readFile(new URL("../docs/content/" + name, import.meta.url)));
const campaign = await loadPracticeCampaign(read, validateEpisode);
const flags = Object.fromEntries(campaign.episodes.map(e => [e.id, true]));
const first = campaign.episodes[0];
const [patient] = first.encounters;
const tasks = assessments(patient.clinical);
const key = encounterKey(first.id, patient.id);
const secret = "PRIVATE-MARKER";

function fixture() {
  const scores = [
    { attempts: 1, firstCorrect: true, mastered: true },
    { attempts: 3, firstCorrect: false, mastered: true },
    { attempts: 2, firstCorrect: false, mastered: false },
    { attempts: 1, mastered: true },
  ];
  return {
    ...createInitialState(), nickname: secret,
    clinical: { [key]: {
      differential: secret, notes: secret, teaching: { handoff: secret },
      scores: Object.fromEntries(scores.map((score, i) => [tasks[i].id, score])),
      finalChallenge: { id: patient.clinical.finalChallenge.id, answer: patient.clinical.finalChallenge.correct },
    } },
  };
}

const summary = learningWeeks(new GameEngine(campaign, fixture(), flags))[0];
const response = { mastery: "On my own", smear: "With help" };
const shared = feedbackRecord(summary, response, true, false);

test("the learning panel counts available cases and Mastery items once and omits closed or missing data", async () => {
  const fresh = learningWeeks(new GameEngine(campaign, null, flags));
  assert.deepEqual(fresh.map(w => w.mastery.total), [13, 12, 12, 12, 12, 12, 11]);
  assert.equal(fresh.reduce((n, w) => n + w.cases, 0), 14);
  assert.ok(fresh.every(w => !attempted(w.mastery) && !w.completed && !w.finals));
  assert.equal(feedbackRecord(fresh[0], response, true, false).counts, undefined);
  const partial = await loadPracticeCampaign(async name => {
    if (name === "week-02.json") throw new Error("offline");
    return read(name);
  }, validateEpisode);
  const restricted = new GameEngine(partial, fixture(), { ...flags, "week-01": false });
  assert.deepEqual(learningWeeks(restricted).map(w => w.week), [3, 4, 5, 6, 7]);
  assert.deepEqual(learningWeeks(new GameEngine(campaign, fixture(), {})), []);
});

test("retries, unresolved items, older credit and locked finals have separate denominators", () => {
  const engine = new GameEngine(campaign, fixture(), flags);
  const before = structuredClone(engine.state);
  const [week] = learningWeeks(engine);
  assert.equal(week.completed, 0);
  assert.deepEqual(week.mastery, { total: 13, firstTry: 1, afterRetry: 1, unresolved: 1, prior: 1 });
  assert.equal(week.finals, 1);
  assert.equal(week.correctFinals, 1);
  assert.equal([...week.skills.values()].reduce((sum, counts) => sum + attempted(counts), 0), 4);
  assert.deepEqual(engine.state, before);
  engine.dispatch({ type: "START_EPISODE", episodeId: first.id });
  assert.deepEqual(learningWeeks(engine)[0], week);
  assert.deepEqual(learningWeeks(new GameEngine(campaign, engine.state, flags))[0], week);
});

test("feedback omits optional progress by default, unrecognized fields and non-survey values", () => {
  const week = { ...summary, nickname: secret, notes: secret };
  const data = { ...response, reasoning: secret, freeText: secret };
  const record = feedbackRecord(week, data, undefined, true);
  assert.deepEqual(record, {
    format: "physicians-trail-feedback-v1", mode: "playtest", week: 1, feedback: response,
  });
  assert.equal(feedbackRecord(week, {}, true, true), null);
  assert.equal(feedbackRecord(week, { freeText: secret }, true, false), null);
  assert.equal(feedbackRecord({ ...week, week: 2 }, { smear: response.smear }, true, false), null);
  assert.equal(feedbackRecord(week, data, "true", false).counts, undefined);
  assert.deepEqual(feedbackRecord(week, data, true, false), shared);
  assert.deepEqual(shared.counts, {
    completed: 0, firstTry: 1, afterRetry: 1, unresolved: 1, prior: 1, finals: 1, correctFinals: 1,
  });
  assert.ok(!JSON.stringify(shared).includes(secret));
  assert.ok(validFeedback(shared));
});

test("the report refuses unknown schemas, extra data, invalid choices and impossible counts", () => {
  const c = shared.counts;
  for (const change of [
    { format: "future" }, { mode: "ranked" }, { week: 8 }, { week: 2 }, { notes: secret },
    { feedback: {} }, { feedback: { ...response, nickname: secret } }, { feedback: { resume: secret } },
    { counts: null }, { counts: { ...c, afterRetry: 12 } }, { counts: { ...c, firstTry: -1 } },
    { counts: { ...c, correctFinals: 2 } }, { counts: { ...c, completed: 1.5 } }, { counts: { ...c, time: 50 } },
  ]) {
    const invalid = { ...shared, ...change };
    assert.equal(validFeedback(invalid), false);
    assert.throws(() => summarizeFeedback([shared, invalid]), /valid weekly/);
  }
});

test("thresholds apply independently to weeks, modes, questions and contributing practice counts", () => {
  const four = Array(4).fill(shared);
  const playtest = feedbackRecord(summary, response, true, true);
  const otherWeek = feedbackRecord({ ...summary, week: 2 }, response, true, false);
  const small = summarizeFeedback([...four, otherWeek, playtest]);
  assert.doesNotMatch(small, /On my own|First try|smear/);
  const fifth = feedbackRecord(summary, { mastery: "With help" }, false, false);
  const limited = summarizeFeedback([...four, fifth, playtest, otherWeek]);
  assert.match(limited, /On my own · 4/);
  assert.doesNotMatch(limited, /smear|First try/);
  const full = summarizeFeedback([...four, shared]);
  assert.match(full, /First try correct · 5 \/ 15/);
  assert.match(full, /Initial misses corrected · 5 \/ 10/);
  assert.match(full, /Mastery items solved · 15 \/ 20/);
  assert.match(full, /Final Challenges correct · 5 \/ 5/);
  const noFinal = { ...shared, counts: { ...shared.counts, finals: 0, correctFinals: 0 } };
  assert.doesNotMatch(summarizeFeedback([...four, noFinal]), /Final Challenges correct/);
});

test("local CLI reads a private batch without disclosing filenames or malformed contents", async t => {
  const tool = fileURLToPath(new URL("./feedback-report.js", import.meta.url));
  const folder = await mkdtemp(join(tmpdir(), "trail-feedback-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  await assert.rejects(reportFromFolder(fileURLToPath(new URL("../docs/", import.meta.url))), /outside/);
  for (let i = 0; i < 5; i++) await writeFile(join(folder, secret + i + ".json"), JSON.stringify(shared));
  const run = () => execFileSync(process.execPath, [tool, folder], { encoding: "utf8", stdio: "pipe" });
  assert.equal(run(), summarizeFeedback(Array(5).fill(shared)));
  await writeFile(join(folder, secret + ".json"), secret);
  assert.throws(run, error => error.status === 1 && error.stdout === "" && !error.stderr.includes(secret));
});
