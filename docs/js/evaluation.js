import { CHAPTER_IDS } from "./chapter-release.js";
import { assessments } from "./clinical-engine.js";

// Read only the existing practice record. Replays, review drills and unsubmitted
// drafts have no separate weight in these counts.
const categories = {
  image: "Image interpretation", sequence: "Mechanisms", laboratory: "Lab interpretation",
  management: "Management", single: "Other single choice", multi: "Multiple selection",
};

function emptyMastery() {
  return { total: 0, firstTry: 0, afterRetry: 0, unresolved: 0, prior: 0 };
}

function outcome(score) {
  if (!score?.attempts) return null;
  if (!score.mastered) return "unresolved";
  if (score.firstCorrect) return "firstTry";
  // Old saves may have credit without a first answer or any record of a retry.
  return score.attempts > 1 ? "afterRetry" : "prior";
}

export function learningWeeks(engine) {
  const weeks = [];
  for (const id of CHAPTER_IDS) {
    const episode = engine.episodes.get(id);
    if (!engine.canOpenEpisode(id) || !episode?.encounters.every(e => e.clinical?.mode === "clinical")) continue;
    const mastery = emptyMastery();
    const skills = new Map();
    let completed = 0;
    let finals = 0;
    let correctFinals = 0;
    for (const encounter of episode.encounters) {
      const config = encounter.clinical;
      const progress = engine.clinicalProgress(episode, encounter);
      if (progress.completedEver || engine.state.completedEncounters.includes(encounter.id)) completed++;
      for (const task of assessments(config)) {
        const label = task === config.diagnosis ? "Diagnosis" : categories[task.type] ?? "Other";
        if (!skills.has(label)) skills.set(label, emptyMastery());
        const result = outcome(progress.scores[task.id]);
        for (const counts of [mastery, skills.get(label)]) {
          counts.total++;
          if (result) counts[result]++;
        }
      }
      if (progress.finalChallenge && progress.finalChallenge.id === config.finalChallenge?.id) {
        finals++;
        if (progress.finalChallenge.correct) correctFinals++;
      }
    }
    weeks.push({ id, title: episode.title, week: episode.week, cases: episode.encounters.length,
      completed, mastery, skills, finals, correctFinals });
  }
  return weeks;
}

export function attempted(mastery) {
  return mastery.firstTry + mastery.afterRetry + mastery.unresolved + mastery.prior;
}

export const FEEDBACK_FORMAT = "physicians-trail-feedback-v1";
const ease = ["On my own", "With help", "I couldn’t", "Didn’t try"];
const usefulness = ["Very helpful", "Somewhat helpful", "Not helpful", "Didn’t use it"];
export function feedbackQuestions(week) {
  return [
    ...(week === 1 ? [{ id: "smear", prompt: "Could you find the first blood smear?", choices: ease }] : []),
    { id: "mastery", prompt: "Could you start the Mastery Check?", choices: ease },
    { id: "resume", prompt: "Could you resume after closing and reopening the game?", choices: ease },
    { id: "reasoning", prompt: "How helpful was the case for connecting findings to a diagnosis?", choices: usefulness },
    { id: "clues", prompt: "How helpful were the clues after a missed question?", choices: usefulness },
    { id: "improve", prompt: "What would you improve first?", choices: [
      "Finding the next step", "Lab results", "Images", "Clinical explanations", "Questions and clues",
      "Saving and resuming", "Mobile layout", "Nothing right now",
    ] },
  ];
}

// Project only allowed fields, even if a caller passes a complete practice record.
export function feedbackRecord(week, answers, includeCounts, playtest) {
  const feedback = {};
  for (const { id, choices } of feedbackQuestions(week.week)) {
    if (choices.includes(answers[id])) feedback[id] = answers[id];
  }
  if (!Object.keys(feedback).length) return null;
  const record = { format: FEEDBACK_FORMAT, mode: playtest ? "playtest" : "practice",
    week: week.week, feedback };
  const { firstTry, afterRetry, unresolved, prior } = week.mastery;
  if (includeCounts === true && (week.completed || attempted(week.mastery) || week.finals)) {
    record.counts = { completed: week.completed, firstTry, afterRetry, unresolved, prior,
      finals: week.finals, correctFinals: week.correctFinals };
  }
  return record;
}
