export const NICKNAME_LIMIT = 24;

export function nickname(value) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && [...name].length <= NICKNAME_LIMIT && !/[\u0000-\u001f\u007f-\u009f]/.test(name) ? name : null;
}

export function finalChallengeCap(config) {
  const challenge = config.finalChallenge;
  if (!challenge) return 0;
  const base = [config.diagnosis, ...config.challenges].reduce((sum, task) => sum + task.xp, 0);
  return challenge.bonusXp ?? Math.round(base / 5);
}

export function lockPracticeChallenge(config, answer) {
  const challenge = config.finalChallenge;
  if (!challenge?.choices.some(({ id }) => id === answer)) return null;
  const correct = answer === challenge.correct;
  return { id: challenge.id, answer, correct, xp: correct ? finalChallengeCap(config) : 0 };
}
