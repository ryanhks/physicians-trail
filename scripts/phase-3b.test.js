import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  applyClinicalAction, availableSpecimens, canStartMastery, createClinicalProgress,
  investigationPlan, labResults,
} from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { validateEpisode } from "../docs/js/engine.js";
import { compareLabs, groupLabResults, isAbnormal } from "../docs/js/lab-results.js";

const read = async file => JSON.parse(await readFile(new URL("../docs/content/" + file, import.meta.url)));
const campaign = await loadPracticeCampaign(read, validateEpisode);
const cases = campaign.episodes.flatMap(e => e.encounters);
assert.equal(cases.length, 14);

test("following required links alone unlocks every walkthrough and Mastery Check without awarding XP", () => {
  for (const { id, clinical: c } of cases) {
    const p = createClinicalProgress(c);
    const act = (kind, key, response) => assert.ok(applyClinicalAction(c, p, { kind, id: key, response }), id + " " + kind + " " + key);
    const { core } = investigationPlan(c, p);
    assert.ok(core.length > 0);
    for (let i = 0; i < core.length; i++) {
      const before = structuredClone(p);
      const { next, completed, core: items } = investigationPlan(c, p);
      assert.deepEqual(p, before);
      assert.equal(completed, i);
      assert.ok(next?.ready && !next.done, id);
      for (const locked of items.filter(item => !item.ready && !item.done)) assert.ok(locked.blocker);
      if (p.tab !== next.tab) act("tab", next.tab);
      if (next.tab === "dialogue") {
        if (p.node !== c.dialogue.start) act("dialogue-topics");
        act("dialogue-choice", next.focusKey.slice("topic-".length));
      } else {
        assert.equal(next.focusKey, "investigate-" + next.item.id);
        act("investigate", next.item.id);
      }
      assert.ok(p.investigated.includes(next.item.id));
    }
    assert.equal(investigationPlan(c, p).completed, core.length);
    assert.equal(investigationPlan(c, p).next, undefined);
    assert.equal(canStartMastery(c, p), false);
    const t = c.teachingSequence;
    const tab = t.activity ? "teaching" : "specimens";
    if (p.tab !== tab) act("tab", tab);
    if (t.activity) act("start-teaching");
    else act("observe-smear", t.observation.choices[0].id);
    for (const step of t.steps) {
      for (const q of step.questions ?? []) act("teaching-answer", q.id, q.choices[0].id);
      act("teaching-next", step.id);
    }
    assert.ok(canStartMastery(c, p), id);
    act("start-mastery");
    assert.deepEqual(p.scores, {});
    assert.deepEqual(p.firstResponses, {});
  }
});

test("gated image requests stay out of the checklist until available and open the requested image", () => {
  let count = 0;
  for (const { clinical: c } of cases) {
    for (const item of c.investigations.filter(i => i.requires?.includes("pass:diagnosis"))) {
      count++;
      const p = createClinicalProgress(c);
      const listed = () => {
        const { core, extra } = investigationPlan(c, p);
        return [...core, ...extra].find(i => i.item === item);
      };
      assert.equal(listed(), undefined);
      p.review.diagnosis = { correct: true };
      assert.equal(listed().required, false);
      assert.equal(listed().tab, "specimens");
      assert.ok(applyClinicalAction(c, p, { kind: "investigate", id: item.id }));
      assert.ok(listed().done);
      assert.ok(availableSpecimens(c, p).some(s => s.id === p.specimenId && item.specimenIds.includes(s.id)));
    }
  }
  assert.equal(count, 3);
});

function recorded(c) {
  return { ...createClinicalProgress(c), investigated: c.investigations.map(i => i.id) };
}

test("panels account for each result once and abnormal filtering uses the recorded flag", () => {
  let total = 0, delayed = 0;
  for (const { clinical: c } of cases) {
    const p = recorded(c);
    const rows = labResults(c, p);
    const groups = groupLabResults(rows, c.investigations);
    total += rows.length;
    assert.equal(groups.size, new Set([...groups.keys()].map(name => name.toLowerCase())).size);
    assert.deepEqual([...groups.values()].flat().map(r => r.id).sort(), c.tests.map(t => t.id).sort());
    for (const row of rows) {
      assert.equal(isAbnormal(row), /^(High|Low|Abnormal)$/.test(row.flag));
      if (row.flag === "Pending") {
        delayed++;
        assert.equal(row.result, null);
        p.review["care-principle"] = { correct: true };
        assert.notEqual(labResults(c, p).find(r => r.id === row.id).result, null);
      }
    }
  }
  assert.equal(total, 284);
  assert.equal(delayed, 3);
});

test("serial views only pair released results with matching units, preserving normals and zero", () => {
  const counts = {};
  for (const { id, clinical: c } of cases) {
    const rows = labResults(c, recorded(c));
    const { pairs } = compareLabs(id, rows);
    if (pairs.length) counts[id] = pairs.length;
    for (const { values: [a, b] } of pairs) {
      assert.equal(a.unit, b.unit);
      assert.equal(compareLabs(id, [b]).pairs.length, 0);
      assert.equal(compareLabs(id, [{ ...a, result: null }, b]).pairs.length, 0);
      assert.equal(compareLabs(id, [a, { ...b, unit: "other" }]).pairs.length, 0);
    }
    if (id === "week-05-patient-a") {
      const results = name => pairs.find(pair => pair.label === name).values.map(v => v.result);
      assert.deepEqual(results("Sediment red cells"), [0, 0]);
      assert.deepEqual(results("Dipstick heme"), ["4+", "1+"]);
      assert.deepEqual(results("Creatinine"), [0.9, 2.8]);
    }
  }
  assert.deepEqual(counts, {
    "week-01-patient-b": 1, "week-02-patient-a": 5, "week-02-patient-b": 1,
    "week-05-patient-a": 8, "week-07-patient-b": 2,
  });
});
