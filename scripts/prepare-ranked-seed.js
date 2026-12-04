import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CHAPTER_IDS } from "../public/js/chapter-release.js";
import { attachFieldChallenges } from "../public/js/content.js";
import { assessments } from "../public/js/clinical-engine.js";
import { validateEpisode } from "../public/js/engine.js";
import { finalChallengeCap } from "../public/js/profile.js";
import { assertApprovedBytes, assertReleasable, clinicalApprovals } from "./release-policy.js";

const [cohort, id, revision = "1"] = process.argv.slice(2);
assert.ok(CHAPTER_IDS.includes(id) && /^[a-z][a-z0-9-]{2,63}$/.test(cohort ?? "") && /^[1-9][0-9]{0,8}$/.test(revision),
  "Usage: node scripts/prepare-ranked-seed.js DEV-COHORT week-01 [REVISION]");
const read = (name) => readFile(new URL("../" + name, import.meta.url));
const approvals = clinicalApprovals(JSON.parse(await read("release-approvals.json")));
const bytes = await read("public/content/" + id + ".json");
assertApprovedBytes(bytes, approvals.get(id)?.contentSha256, id);
const episode = validateEpisode(JSON.parse(bytes));
assertReleasable(episode, approvals);
attachFieldChallenges({ episodes: [episode] }, JSON.parse(await read("public/content/field-challenges.json")));
validateEpisode(episode);
const quote = (value) => "'" + String(value).replaceAll("'", "''") + "'";
const ids = episode.encounters.map(({ id }) => id);
const statements = ["begin;", "set local standard_conforming_strings = on;",
  "insert into trail_private.units (cohort_id,unit_id,title,case_ids) values (" +
  [quote(cohort), quote(episode.id), quote(episode.title), "array[" + ids.map(quote).join(",") + "]"].join(",") +
  ") on conflict (cohort_id,unit_id) do update set title = excluded.title, case_ids = excluded.case_ids;"];

for (const { id: caseId, clinical } of episode.encounters) {
  const ranked = assessments(clinical).map((task) => ({
    id: task.id, type: task.type, prompt: task.prompt, choices: task.options, items: task.items,
    answer: task.correct, explanation: task.explanation, xp: task.xp,
    mechanism: task.mechanism ?? (task.type === "sequence"), optional: task.id !== clinical.diagnosis.id && task.optional === true,
  }));
  const final = clinical.finalChallenge;
  const bonus = final ? { ...final, type: "single", answer: final.correct, xp: finalChallengeCap(clinical) } : null;
  statements.push("insert into trail_private.cases (cohort_id,unit_id,case_id,revision,questions,challenge) values (" +
    [quote(cohort), quote(episode.id), quote(caseId), revision, quote(JSON.stringify(ranked)),
      bonus ? quote(JSON.stringify(bonus)) : "null"].join(",") + ") on conflict (cohort_id,unit_id,case_id) do update set " +
    "revision = excluded.revision, questions = excluded.questions, challenge = excluded.challenge " +
    "where trail_private.cases.revision < excluded.revision;");
}
console.log([...statements, "commit;"].join("\n"));
