import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { assessments, availableSpecimens, eligible, taskFeedback } from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { GameEngine, validateEpisode } from "../docs/js/engine.js";
import { missedQuestions, reviewSession } from "../docs/js/missed-review.js";

const read = async file => JSON.parse(await readFile(new URL("../docs/content/" + file, import.meta.url)));
const campaign = await loadPracticeCampaign(read, validateEpisode);
const flags = Object.fromEntries(campaign.episodes.map(e => [e.id, true]));
const cases = campaign.episodes.flatMap(e => e.encounters.map(a => a.clinical));

test("walkthrough choices are balanced across the course, including the initial observation", () => {
  const positions = [0, 0, 0, 0];
  for (const { teachingSequence: t } of cases) {
    for (const q of [t.observation, ...t.steps.flatMap(step => step.questions ?? [])].filter(Boolean)) {
      const index = q.choices.findIndex(o => o.id === q.correct);
      assert.ok(index >= 0 && index < positions.length);
      positions[index]++;
    }
  }
  assert.deepEqual(positions, [6, 6, 6, 6]);
});

test("each miss targets the chosen distractor, the first misplaced step or an incomplete selection", () => {
  let distractors = 0;
  let sequences = 0;
  const tasks = cases.flatMap(assessments);
  assert.equal(tasks.length, 84);
  for (const task of tasks) {
    assert.ok(!task.objectives.includes(task.prompt));
    assert.equal(taskFeedback(task, { correct: true }).explanation, task.explanation);
    if (task.type === "sequence") {
      sequences++;
      const order = [...task.correct];
      [order[1], order[2]] = [order[2], order[1]];
      const result = taskFeedback(task, { correct: false, response: order });
      assert.match(result.cue, /step 2\b/);
      assert.equal(result.explanation, null);
      assert.ok(result.options.every(o => o.label === task.options.find(o => o.id === order[1]).label));
      continue;
    }
    const correct = [task.correct].flat();
    if (task.type === "multi") {
      const incomplete = taskFeedback(task, { correct: false, response: [correct[0]] });
      assert.ok(incomplete.cue);
      assert.deepEqual(incomplete.options, []);
    }
    for (const { id, label, feedback, distractorExplanation } of task.options) {
      if (correct.includes(id)) continue;
      distractors++;
      assert.ok(feedback?.trim() && distractorExplanation?.trim());
      const response = task.type === "multi" ? [correct[0], id] : id;
      const result = taskFeedback(task, { correct: false, response });
      assert.deepEqual(result.options, [{ label, feedback }]);
      assert.equal(result.explanation, null);
    }
  }
  assert.equal(distractors, 211);
  assert.equal(sequences, 13);
});

function miss(q) {
  if (q.type === "sequence") return [...q.correct].reverse();
  if (q.type === "multi") return [q.correct[0]];
  return (q.options ?? q.choices).find(o => o.id !== q.correct).id;
}

// Build real saves via the practice engine so a change to scoring or restoration
// cannot silently empty the review list.
function play(wrong) {
  const game = new GameEngine(campaign, null, flags);
  const go = (type, fields = {}) => assert.ok(game.dispatch({ type, ...fields }), type + " " + (fields.kind ?? ""));
  const act = (kind, id, response) => go("CLINICAL", { kind, id, response });
  const answer = q => wrong ? miss(q) : q.correct;
  go("SET_NICKNAME", { value: "Student" });
  go("COMPLETE_WELCOME");
  go("OPEN_CAMPAIGN");
  for (const episode of campaign.episodes) {
    go("START_EPISODE", { episodeId: episode.id });
    if (game.state.screen === "intro") go("CONTINUE_INTRO");
    for (const { clinical: c } of episode.encounters) {
      if (game.state.screen === "transition") go("CONTINUE_TRANSITION");
      const progress = () => game.clinicalProgress();
      const t = c.teachingSequence;
      for (const choice of c.dialogue.nodes.find(node => node.id === c.dialogue.start).choices) {
        if (!eligible(choice, progress())) continue;
        act("dialogue-choice", choice.id);
        if (progress().node !== c.dialogue.start) act("dialogue-topics");
      }
      act("tab", "investigation");
      for (const item of c.investigations) {
        if (eligible(item, progress()) && !progress().investigated.includes(item.id)) act("investigate", item.id);
      }
      if (t.activity) {
        act("tab", "teaching");
        act("start-teaching");
      } else {
        act("tab", "specimens");
        act("stage-observation", answer(t.observation));
        act("observe-smear", answer(t.observation));
      }
      for (const step of t.steps) {
        for (const q of step.questions ?? []) act("teaching-answer", q.id, answer(q));
        act("teaching-next", step.id);
      }
      act("start-mastery");
      for (const id of t.mastery.order) {
        const q = assessments(c).find(item => item.id === id);
        if (wrong) act("submit", id, miss(q));
        act("submit", id, q.correct);
        if (id !== t.mastery.order.at(-1)) act("mastery-next", id);
      }
      assert.equal(missedQuestions(game, episode.id).some(item => item.encounter.clinical === c), false);
      act("complete");
      go("PRACTICE_CHALLENGE", { kind: "lock", answer: answer(c.finalChallenge) });
      go("PRACTICE_CHALLENGE", { kind: "continue" });
    }
    go("OPEN_CAMPAIGN");
  }
  return new GameEngine(campaign, structuredClone(game.state), flags);
}

test("perfect play has no misses, including after reload", () => {
  assert.deepEqual(missedQuestions(play(false)), []);
});

test("review can retry all 122 misses without changing the saved campaign or a locked challenge", () => {
  const game = play(true);
  const before = JSON.stringify(game.state);
  const items = missedQuestions(game);
  assert.equal(items.length, 122);
  const session = reviewSession(items);
  for (const [i, { task, evidence, encounter }] of items.entries()) {
    assert.deepEqual(evidence.review, {});
    assert.equal(evidence.notes, "");
    if (task.specimenId) {
      assert.ok(availableSpecimens(encounter.clinical, evidence).some(s => s.id === task.specimenId));
    }
    assert.equal(session.submit(i, null), false);
    assert.equal(session.result(i), undefined);
    assert.ok(session.submit(i, miss(task)));
    assert.equal(session.result(i).correct, false);
    assert.ok(session.submit(i, task.correct));
    assert.equal(session.result(i).correct, true);
    assert.equal(session.submit(i, miss(task)), false);
  }
  assert.equal(reviewSession(items).result(0), undefined);
  assert.equal(JSON.stringify(game.state), before);
  const week = campaign.episodes[0];
  const subset = missedQuestions(game, week.id);
  assert.equal(subset.length, items.filter(item => week.encounters.includes(item.encounter)).length);
  const locked = new GameEngine(campaign, structuredClone(game.state), { ...flags, [week.id]: false });
  assert.equal(missedQuestions(locked).length, items.length - subset.length);

  assert.ok(game.dispatch({ type: "START_EPISODE", episodeId: week.id }));
  const replay = missedQuestions(game, week.id);
  assert.equal(replay.length, subset.filter(item => item.kind !== "Walkthrough").length);
  assert.ok(replay.every(item => item.kind !== "Walkthrough"));
});
