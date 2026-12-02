export const STATE_VERSION = 1;

const VALID_SCREENS = new Set([
  "title",
  "campaign",
  "encounter",
  "feedback",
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

export function hydrateState(candidate) {
  const initial = createInitialState();
  if (!candidate || candidate.stateVersion !== STATE_VERSION || typeof candidate !== "object") {
    return initial;
  }

  const textScale = Number(candidate.settings?.textScale);
  return {
    ...initial,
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
    completedEpisodes: stringArray(candidate.completedEpisodes),
    feedback:
      candidate.feedback && typeof candidate.feedback === "object"
        ? { ...candidate.feedback }
        : null,
    settings: {
      textScale: [0.9, 1, 1.1, 1.2].includes(textScale) ? textScale : 1,
    },
  };
}

export function findingKey(encounterId, findingId) {
  return `${encounterId}:${findingId}`;
}

export function attemptKey(encounterId, challengeId) {
  return `${encounterId}:${challengeId}`;
}
