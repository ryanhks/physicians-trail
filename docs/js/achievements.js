import { CHAPTER_IDS } from "./chapter-release.js";
import { assessments, gradeAssessment } from "./clinical-engine.js";

const titles = {
  "first-case": "First Case",
  "mechanism-mastery": "Mechanism Mastery",
  "challenge-solved": "Challenge Solved",
  ...Object.fromEntries(CHAPTER_IDS.map((id, index) => ["chapter:" + id, "Chapter " + (index + 1) + " Complete"])),
};

export const ACHIEVEMENT_ART = Object.freeze(Object.fromEntries(Object.keys(titles).map((id) => [
  id, "assets/art/achievements/" + id.replace("chapter:", "") + ".png",
])));

export function achievementTitle(id) {
  return typeof id === "string" && Object.hasOwn(titles, id) ? titles[id] : null;
}

export function restoreAchievements(saved) {
  if (!Array.isArray(saved)) return [];
  const valid = new Map();
  for (const record of saved) {
    const { id, episodeId } = record ?? {};
    if (!achievementTitle(id) || !CHAPTER_IDS.includes(episodeId) || valid.has(id)) continue;
    if (id.startsWith("chapter:") && id !== "chapter:" + episodeId) continue;
    valid.set(id, { id, episodeId });
  }
  return [...valid.values()];
}

function award(state, id, episodeId) {
  if (!state.achievements.some((badge) => badge.id === id)) state.achievements.push({ id, episodeId });
}

export function awardCaseAchievements(state, episodeId, config, progress, finishedReview = true) {
  if (!CHAPTER_IDS.includes(episodeId) || config?.mode !== "clinical") return;
  award(state, "first-case", episodeId);
  if (!finishedReview || !progress) return;

  const mechanism = assessments(config).filter((task) => task.mechanism ?? task.type === "sequence");
  if (mechanism.length && mechanism.every((task) => {
    if (Object.hasOwn(progress.firstResponses, task.id)) return gradeAssessment(task, progress.firstResponses[task.id]);
    return progress.review[task.id]?.correct === true && progress.scores[task.id]?.firstCorrect === true;
  })) award(state, "mechanism-mastery", episodeId);

  awardChallengeAchievement(state, episodeId, progress.finalChallenge);
}

export function awardChallengeAchievement(state, episodeId, result) {
  if (result?.correct && CHAPTER_IDS.includes(episodeId)) award(state, "challenge-solved", episodeId);
}

export function awardChapterAchievement(state, episodeId) {
  if (CHAPTER_IDS.includes(episodeId)) award(state, "chapter:" + episodeId, episodeId);
}
