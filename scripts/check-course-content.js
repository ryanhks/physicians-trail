import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { assessments, isChoiceAssessment } from "../docs/js/clinical-engine.js";
import { attachFieldChallenges, loadGameContent } from "../docs/js/content.js";
import { validateContentBundle, validateEpisode } from "../docs/js/engine.js";
import { checkFinals } from "./practice-pages.js";

const read = async (name) => JSON.parse(await readFile(new URL("../docs/content/" + name, import.meta.url), "utf8"));
const bundle = await loadGameContent(read);
const book = await read("field-challenges.json");
validateContentBundle(attachFieldChallenges(bundle, book));
checkFinals(bundle, book);
const training = validateEpisode(await read("clinical-demo.json"));

const historyCategories = new Set(["intake", "present", "past", "medication", "family", "social"]);
let clinicalCases = 0;
let questions = 0;
for (const episode of [...bundle.episodes, training]) {
  for (const { id, clinical } of episode.encounters) {
    const sequence = clinical.teachingSequence;
    const assessed = assessments(clinical).map(({ id, options }) => ({ id, choices: options }));
    const prompts = sequence?.steps.flatMap(({ questions = [] }) => questions) ?? [];
    const observation = sequence?.observation ? [{ id: "observation", choices: sequence.observation.choices }] : [];
    const final = clinical.finalChallenge ? [clinical.finalChallenge] : [];

    for (const { id: question, choices } of [...assessed, ...prompts, ...observation, ...final]) {
      const labels = new Set(choices.map(({ label }) => label.trim()));
      assert.ok(labels.size >= 4, id + "/" + question + " needs at least four distinct choices");
      questions += 1;
    }
    if (clinical.mode !== "clinical") continue;
    clinicalCases += 1;
    for (const task of assessments(clinical)) {
      const name = id + "/" + task.id;
      assert.ok(task.objectives.every(text => text.trim() !== task.prompt.trim()),
        name + " repeats the question as an objective");
      if (!isChoiceAssessment(task)) continue;
      for (const option of task.options) {
        if ([task.correct].flat().includes(option.id)) continue;
        assert.ok(option.feedback?.trim() && option.distractorExplanation?.trim(),
          name + "/" + option.id + " needs both a retry clue and a post-success explanation");
      }
    }
    const recorded = new Set(clinical.dialogue.nodes.flatMap(({ choices }) =>
      choices.flatMap(({ recordInvestigationIds = [] }) => recordInvestigationIds)));
    const topics = clinical.investigations.filter((item) =>
      historyCategories.has(item.category) && recorded.has(item.id) && item.findingIds?.length);
    assert.ok(topics.length >= 4 && new Set(topics.flatMap(({ findingIds }) => findingIds)).size >= 4,
      id + " needs at least four logged history topics");
  }
}
console.log("Checked " + clinicalCases + " clinical histories and " + questions + " questions.");
