import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  assessments, availableSpecimens, createClinicalProgress, eligible, labResults, restoreClinicalProgress,
} from "../docs/js/clinical-engine.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { validateEpisode } from "../docs/js/engine.js";

const read = async file => JSON.parse(await readFile(new URL("../docs/content/" + file, import.meta.url)));
const campaign = await loadPracticeCampaign(read, validateEpisode);
const cases = campaign.episodes.flatMap(w => w.encounters.map(e => e.clinical));

test("the five clinical decisions and six prognosis discussions do not add graded tasks", () => {
  assert.deepEqual(campaign.unavailable, []);
  assert.equal(cases.length, 14);
  assert.deepEqual(cases.map(c => (c.caseQuestions ?? []).map(q => q.type).join("/")), [
    "", "", "workup", "", "workup", "treatment", "prognosis", "",
    "prognosis", "prognosis", "treatment", "prognosis", "treatment/prognosis", "prognosis",
  ]);
  assert.equal(cases.flatMap(assessments).length, 84);
  assert.equal(cases.flatMap(c => c.tests).length, 284);
  for (const config of cases) {
    const previous = structuredClone(config);
    delete previous.caseQuestions;
    const saved = createClinicalProgress(previous);
    saved.notes = "Earlier handoff";
    saved.finalChallenge = { id: config.finalChallenge.id, answer: config.finalChallenge.correct };
    assert.deepEqual(restoreClinicalProgress(config, saved), restoreClinicalProgress(previous, saved));
  }
});

test("discussion types are distinct and each needs a prompt and explanation", () => {
  for (const change of [{ type: "unknown" }, { prompt: "" }, { explanation: " " }, { type: "prognosis" }]) {
    const week = structuredClone(campaign.episodes[6]);
    Object.assign(week.encounters[0].clinical.caseQuestions[0], change);
    assert.throws(() => validateEpisode(week), /caseQuestions/);
  }
});

test("the initial histories agree with the chart and revised questions", () => {
  for (const config of cases.slice(0, 3)) {
    for (const id of ["history-1", "history-3", "history-5", "history-2", "history-pain-pattern"]) {
      const record = config.findings.find(f => f.id === id);
      if (record) assert.equal(record.text, config.dialogue.nodes.find(n => n.id === id).text);
    }
  }
  assert.equal(cases[0].tests.find(t => t.id === "hgb").value, 7);
  assert.match(cases[0].findings.find(f => f.id === "history-3").text, /four days/);
  assert.match(cases[1].findings.find(f => f.id === "history-5").text, /herbal remedy/);
  assert.match(cases[2].findings.find(f => f.id === "exam-1").text, /No palpable lymphadenopathy or hepatosplenomegaly/);
  assert.doesNotMatch(cases[2].teachingSequence.steps[1].questions[0].prompt, /fever/);
});

test("post-answer images and the radiograph annotation stay hidden until a correct answer", () => {
  for (const [config, id, extras] of [[cases[0], "morphology", ["bite-heinz"]], [cases[1], "aki", ["tubules", "iron"]]]) {
    const p = createClinicalProgress(config);
    p.investigated.push("review-smear");
    for (const correct of [false, true]) {
      p.review[id] = { correct };
      assert.deepEqual(availableSpecimens(config, p).map(s => s.id), correct ? ["smear", ...extras] : ["smear"]);
    }
  }
  const marker = cases[9].specimens[0].annotations[0];
  const p = createClinicalProgress(cases[9]);
  assert.equal(eligible(marker, p), false);
  p.review.diagnosis = { correct: true };
  assert.equal(eligible(marker, p), true);
});

test("ADAMTS13 is unavailable for initial sepsis management", () => {
  const config = cases[4];
  const p = createClinicalProgress(config);
  p.investigated.push("review-panel-3");
  const later = () => labResults(config, p).find(r => r.label.startsWith("ADAMTS13"));
  assert.equal(later().result, null);
  p.review["care-principle"] = { correct: true };
  assert.equal(later().result, 47);
  assert.match(later().label, /simulated/);
});
