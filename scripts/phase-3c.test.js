import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  applyClinicalAction, CHART_LIMIT, createClinicalProgress, restoreClinicalProgress, scoreSummary,
} from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { GameEngine, validateEpisode } from "../docs/js/engine.js";

const read = async file => JSON.parse(await readFile(new URL("../docs/content/" + file, import.meta.url)));
const campaign = await loadPracticeCampaign(read, validateEpisode);
const encounters = campaign.episodes.flatMap(episode => episode.encounters);
assert.equal(encounters.length, 14);

function ready(config) {
  const p = createClinicalProgress(config);
  p.tab = config.teachingSequence.activity ? "teaching" : "specimens";
  p.investigated = config.investigations.filter(i => !i.requires?.some(r => r.startsWith("pass:"))).map(i => i.id);
  return p;
}

function start(config, p, handoff) {
  const { observation } = config.teachingSequence;
  return applyClinicalAction(config, p, observation
    ? { kind: "observe-smear", id: observation.choices[0].id, handoff }
    : { kind: "start-teaching", handoff });
}

function edit(config, p, value) {
  assert.ok(applyClinicalAction(config, p, { kind: "edit-chart", field: "differential", value }));
}

test("all cases offer distinct handoffs and all weeks have a comparison with a rationale", () => {
  assert.equal(new Set(encounters.map(a => a.clinical.teachingSequence.handoffPrompt.trim())).size, 14);
  assert.equal(campaign.episodes.length, 7);
  for (const week of campaign.episodes) {
    assert.ok(week.debrief.comparison.prompt.trim());
    assert.ok(week.debrief.comparison.explanation.trim());
    const invalid = structuredClone(week);
    invalid.debrief.comparison.challengeCaseId = "other-week";
    assert.throws(() => validateEpisode(invalid), /challengeCaseId/);
    delete invalid.debrief.comparison;
    invalid.encounters[0].clinical.teachingSequence.handoffPrompt = " ";
    assert.throws(() => validateEpisode(invalid), /handoffPrompt/);
  }
  const week = campaign.episodes.find(e => e.week === 5);
  assert.equal(week.debrief.comparison.challengeCaseId, week.encounters[0].id);
  assert.match(week.encounters[0].clinical.finalChallenge.explanation, /myoglobin/);
});

test("each saved handoff survives later edits, walkthrough review and reload without affecting attempts or XP", () => {
  for (const { clinical: c, id } of encounters) {
    let p = ready(c);
    const before = scoreSummary(p);
    edit(c, p, "  " + id + "\nOriginal evidence  ");
    assert.ok(start(c, p, "save"));
    edit(c, p, "Revised after teaching");
    assert.equal(start(c, p, "save"), false);
    p = restoreClinicalProgress(c, JSON.parse(JSON.stringify(p)));
    assert.equal(p.differential, "Revised after teaching");
    for (const step of c.teachingSequence.steps) {
      for (const q of step.questions ?? []) {
        assert.ok(applyClinicalAction(c, p, { kind: "teaching-answer", id: q.id, response: q.choices[0].id }));
      }
      assert.ok(applyClinicalAction(c, p, { kind: "teaching-next", id: step.id }));
    }
    assert.ok(applyClinicalAction(c, p, { kind: "teaching-review" }));
    assert.equal(p.teaching.handoff, id + "\nOriginal evidence");
    assert.deepEqual(p.firstResponses, {});
    assert.deepEqual(p.review, {});
    assert.deepEqual(scoreSummary(p), before);
  }
});

test("skip keeps notes private to the notebook and follows the original walkthrough path", () => {
  for (const { clinical: c } of encounters) {
    const p = ready(c);
    edit(c, p, "  \n");
    assert.equal(start(c, p, "save"), false);
    assert.equal(start(c, p, "unknown"), false);
    edit(c, p, "Notebook only");
    const legacy = structuredClone(p);
    assert.ok(start(c, p, "skip"));
    assert.ok(start(c, legacy));
    assert.equal(restoreClinicalProgress(c, p).teaching.handoff, null);
    assert.equal(restoreClinicalProgress(c, legacy).teaching.handoff, undefined);
    delete p.teaching.handoff;
    assert.deepEqual(p, legacy);
  }
});

test("the smear choice can be resumed before mentor feedback and cannot be swapped on submission", () => {
  const c = encounters[0].clinical;
  const [first, second] = c.teachingSequence.observation.choices;
  const p = ready(c);
  assert.ok(applyClinicalAction(c, p, { kind: "stage-observation", id: first.id }));
  const restored = restoreClinicalProgress(c, p);
  assert.equal(restored.teaching.pendingObservation, first.id);
  assert.equal(restored.teaching.answer, undefined);
  assert.equal(restored.teaching.stepId, undefined);
  assert.equal(applyClinicalAction(c, restored, { kind: "observe-smear", id: second.id, handoff: "skip" }), false);
  assert.equal(applyClinicalAction(c, restored, { kind: "teaching-next", id: c.teachingSequence.steps[0].id }), false);
  assert.ok(start(c, restored, "skip"));
  assert.equal(restored.teaching.pendingObservation, undefined);
  assert.equal(restored.teaching.answer, first.id);
});

test("a handoff cannot bypass evidence gates and corrupt snapshots are discarded or bounded", () => {
  for (const { clinical: c } of encounters) {
    const p = ready(c);
    p.investigated = [];
    edit(c, p, "x".repeat(CHART_LIMIT + 50));
    assert.equal(start(c, p, "save"), false);
    assert.equal(start(c, p, "skip"), false);
    assert.equal(p.teaching.handoff, undefined);
    p.investigated = ready(c).investigated;
    assert.ok(start(c, p, "save"));
    assert.equal(p.teaching.handoff.length, CHART_LIMIT);
    p.teaching.handoff = ["unexpected"];
    assert.equal(restoreClinicalProgress(c, p).teaching.handoff, undefined);
    p.teaching.handoff = "x".repeat(CHART_LIMIT + 20);
    assert.equal(restoreClinicalProgress(c, p).teaching.handoff.length, CHART_LIMIT);
  }
});

test("parking, reloading and resetting keep handoffs scoped to the right patient", () => {
  const flags = { "week-01": true, "week-02": true };
  let game = new GameEngine(campaign, null, flags);
  const enter = episodeId => {
    assert.ok(game.dispatch({ type: "START_EPISODE", episodeId }));
    if (game.state.screen === "intro") game.dispatch({ type: "CONTINUE_INTRO" });
  };
  enter("week-02");
  const c = game.currentEncounter().clinical;
  assert.ok(game.dispatch({ type: "CLINICAL", kind: "edit-chart", field: "differential", value: "Week 2 idea" }));
  Object.assign(game.clinicalProgress(), { tab: "teaching", investigated: ready(c).investigated });
  assert.ok(game.dispatch({ type: "CLINICAL", kind: "start-teaching", handoff: "save" }));
  enter("week-01");
  assert.equal(game.clinicalProgress().teaching.handoff, undefined);
  game = new GameEngine(campaign, structuredClone(game.state), flags);
  enter("week-02");
  assert.equal(game.clinicalProgress().teaching.handoff, "Week 2 idea");
  game.dispatch({ type: "RESET" });
  assert.ok(!JSON.stringify(game.state).includes("Week 2 idea"));
});
