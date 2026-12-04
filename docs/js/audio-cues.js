import { labResults } from "./clinical-engine.js";

const canRevealResults = new Set(["dialogue-choice", "investigate", "submit"]);

function availableResults(config, progress) {
  return labResults(config, progress).filter(({ result }) => result !== null).length;
}

export function dispatchWithAudio(engine, action, play) {
  const clinical = action.type === "CLINICAL";
  const final = action.type === "PRACTICE_CHALLENGE";
  const config = clinical || final ? engine.currentEncounter()?.clinical : null;
  const progress = config ? engine.clinicalProgress() : null;
  const readLabs = progress && canRevealResults.has(action.kind);
  const resultsBefore = readLabs ? availableResults(config, progress) : 0;
  const xpBefore = action.kind === "submit" ? progress?.scores[action.id]?.xp ?? 0 : 0;
  const codexEarnedBefore = progress?.completedEver;
  if (!engine.dispatch(action)) return;

  if (clinical) {
    const updated = readLabs ? engine.clinicalProgress() : null;
    if (action.kind === "dialogue-choice" || action.kind === "dialogue-topics") play("dialogue");
    if (action.kind === "submit") {
      play(updated.review[action.id].correct ? "correct-answer" : "incorrect-answer");
      if (updated.scores[action.id].xp > xpBefore) play("xp-earned");
    }
    if (updated && availableResults(config, updated) > resultsBefore) play("lab-results");
    if (action.kind === "complete" && config.codex && !codexEarnedBefore && engine.state.screen !== "final-challenge") play("codex-unlock");
  }
  if (final && action.kind === "lock") {
    const result = engine.clinicalProgress().finalChallenge;
    play(result.correct ? "correct-answer" : "incorrect-answer");
    if (result.xp > 0) play("xp-earned");
  }
  if (final && action.kind === "continue" && config.codex && !codexEarnedBefore) play("codex-unlock");
  if (action.type === "CONTINUE_INTRO" || action.type === "CONTINUE_TRANSITION") play("dialogue");
  if (action.type === "SUBMIT_ANSWER") play(engine.state.feedback.correct ? "correct-answer" : "incorrect-answer");
  if ((action.type === "CONTINUE" || ((clinical || final) && ["complete", "continue"].includes(action.kind))) && engine.state.screen === "end") {
    play("chapter-complete");
  }
}
