import { nickname } from "./profile.js";
import { restoreAchievements } from "./achievements.js";

export const STATE_VERSION = 1;

const VALID_SCREENS = new Set([
  "title",
  "campaign",
  "intro",
  "encounter",
  "feedback",
  "final-challenge",
  "transition",
  "end",
]);

export function createInitialState() {
  return {
    stateVersion: STATE_VERSION,
    screen: "title",
    currentEpisodeId: null,
    encounterIndex: 0,
    revealedFindings: {},
    notebook: [],
    attempts: {},
    completedEncounters: [],
    completedEpisodes: [],
    achievements: [],
    feedback: null,
    settings: {
      textScale: 1,
    },
  };
}

function stringArray(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item) => typeof item === "string"))];
}

function sessionSnapshots(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([id, item]) =>
    /^[a-z0-9][a-z0-9-]*$/.test(id) && item && ["intro", "encounter", "feedback", "transition", "final-challenge"].includes(item.screen) &&
    Number.isInteger(item.encounterIndex) && item.encounterIndex >= 0
  ).map(([id, item]) => [id, {
    screen: item.screen, encounterIndex: item.encounterIndex, feedback: item.feedback ?? null,
  }]));
}

export function hydrateState(candidate) {
  const initial = createInitialState();
  if (!candidate || candidate.stateVersion !== STATE_VERSION || typeof candidate !== "object") {
    return initial;
  }

  const textScale = Number(candidate.settings?.textScale);
  const name = nickname(candidate.nickname);
  const completedEpisodes = stringArray(candidate.completedEpisodes);
  const parkedEpisodes = sessionSnapshots(candidate.parkedEpisodes);
  // Earlier profiles have no welcome flag. Existing trail progress indicates that the profile can resume.
  const legacyProgress = candidate.screen === "campaign" || (typeof candidate.currentEpisodeId === "string" && Boolean(candidate.currentEpisodeId)) ||
    completedEpisodes.length > 0 || Object.keys(parkedEpisodes).length > 0;
  const welcomeComplete = candidate.welcomeComplete === true ||
    (candidate.welcomeComplete === undefined && legacyProgress);
  return {
    ...initial,
    ...(name ? { nickname: name, welcomeComplete } : {}),
    screen: VALID_SCREENS.has(candidate.screen) ? candidate.screen : initial.screen,
    currentEpisodeId:
      typeof candidate.currentEpisodeId === "string" ? candidate.currentEpisodeId : null,
    encounterIndex:
      Number.isInteger(candidate.encounterIndex) && candidate.encounterIndex >= 0
        ? candidate.encounterIndex
        : 0,
    revealedFindings:
      candidate.revealedFindings && typeof candidate.revealedFindings === "object"
        ? { ...candidate.revealedFindings }
        : {},
    notebook: Array.isArray(candidate.notebook)
      ? candidate.notebook.filter(
          (entry) =>
            entry &&
            typeof entry.id === "string" &&
            typeof entry.heading === "string" &&
            typeof entry.text === "string",
        )
      : [],
    attempts:
      candidate.attempts && typeof candidate.attempts === "object"
        ? { ...candidate.attempts }
        : {},
    completedEncounters: stringArray(candidate.completedEncounters),
    completedEpisodes,
    achievements: restoreAchievements(candidate.achievements),
    ...(candidate.clinical && typeof candidate.clinical === "object" && !Array.isArray(candidate.clinical)
      ? { clinical: { ...candidate.clinical } } : {}),
    ...(candidate.parkedEpisodes ? { parkedEpisodes } : {}),
    feedback:
      candidate.feedback && typeof candidate.feedback === "object"
        ? { ...candidate.feedback }
        : null,
    settings: {
      textScale: [0.9, 1, 1.1, 1.2].includes(textScale) ? textScale : 1,
      ...(typeof candidate.settings?.typewriter === "boolean" ? { typewriter: candidate.settings.typewriter } : {}),
    },
  };
}

export function findingKey(encounterId, findingId) {
  return `${encounterId}:${findingId}`;
}

export function attemptKey(encounterId, challengeId) {
  return `${encounterId}:${challengeId}`;
}
