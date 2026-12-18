import { assessments, scoreSummary } from "./clinical-engine.js";
import { append, button, element, heading, multilineText, scene } from "./ui.js";
import { episodeAchievements } from "./milestone-ui.js";

export function episodeReview(episode, engine, returnToMap, openCodex, account, openFinale) {
  const cases = episode.encounters.map((encounter) => ({
    encounter,
    cap: assessments(encounter.clinical).reduce((xp, task) => xp + task.xp, 0),
    score: scoreSummary(engine.clinicalProgress(episode, encounter)),
    challenge: engine.clinicalProgress(episode, encounter).finalChallenge,
  }));
  const totals = cases.reduce((sum, { cap, score }) => ({
    xp: sum.xp + score.xp, cap: sum.cap + cap,
    first: sum.first + score.firstCorrect, attempts: sum.attempts + score.attempted,
  }), { xp: 0, cap: 0, first: 0, attempts: 0 });
  const ranked = account?.units.find(({ unitId }) => unitId === episode.id);
  const bonus = cases.reduce((total, item) => total + (item.challenge?.xp ?? 0), 0);
  const controls = append(element("div", "paper interlude-controls"),
    element("h2", "panel-title", "Episode progress"),
    engine.state.nickname && element("p", "", engine.state.nickname),
    element("p", "xp-total", totals.xp + " / " + totals.cap + " XP"),
    ranked && element("p", "chart-count", "Practice mastery"),
    cases.some(({ challenge }) => challenge) && element("p", "", "Practice Challenge XP: " + bonus),
    element("p", "chart-count", "First attempts: " + totals.first + " correct of " + totals.attempts),
    ranked && element("p", "", "Ranked unit score: " + ranked.baseXp + " base XP + " + ranked.challengeXp + " Challenge XP = " + ranked.totalXp + " XP"),
    episodeAchievements(engine.state.achievements, episode.id),
    openFinale && button("Continue to the Credits", openFinale, {
      className: "game-button amber-button", shortcut: 1, primary: true,
    }),
    button("Return to island map", returnToMap, {
      className: openFinale ? "game-button" : "game-button amber-button",
      shortcut: openFinale ? 2 : 1, primary: !openFinale,
    }),
    button("Open medical codex", openCodex, { className: "game-button", icon: "codex", shortcut: openFinale ? 3 : 2 }),
  );
  const comparison = element("div", "episode-review-cases");
  for (const [index, { encounter, cap, score }] of cases.entries()) {
    const config = encounter.clinical;
    const diagnosis = config.diagnosis.options.find((item) => item.id === config.diagnosis.correct);
    const card = append(element("article", "paper episode-review-case"),
      element("p", "assessment-type", "Patient " + (index === 0 ? "A" : "B") + " · " + encounter.title),
      element("h2", "panel-title", diagnosis.label),
      element("p", "chart-count", score.xp + " / " + cap + " XP · " + score.firstCorrect + " of " + score.attempted + " correct on first attempt"),
    );
    for (const [type, title] of [["sequence", "Mechanism"], ["image", "Specimen teaching point"]]) {
      const task = config.challenges.find((challenge) => challenge.type === type);
      if (task) {
        const specimen = config.specimens.find(({ id }) => id === task.specimenId);
        const label = /smear/i.test(specimen?.title ?? "") ? "Smear teaching point" : title;
        append(card, element("h3", "", label), multilineText("p", "", task.explanation));
      }
    }
    comparison.append(card);
  }
  return append(element("section", "interlude episode-review"),
    heading("Week " + episode.week + " · Complete", "Compare the two encounters"),
    append(element("div", "episode-review-overview"),
      scene({ ...episode.debriefScene, art: null }, episode.debrief.summary), controls),
    comparison,
  );
}
