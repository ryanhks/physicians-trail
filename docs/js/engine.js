import {
  attemptKey,
  createInitialState,
  findingKey,
  hydrateState,
} from "./state.js";
import { validateClinical } from "./clinical-schema.js";
import {
  applyClinicalAction, canCompleteClinical, createClinicalProgress, encounterKey, restoreClinicalProgress,
} from "./clinical-engine.js";
import { CHAPTER_IDS } from "./chapter-release.js";
import { lockPracticeChallenge, nickname } from "./profile.js";
import { awardCaseAchievements, awardChallengeAchievement, awardChapterAchievement } from "./achievements.js";

const ACTIVE_SCREENS = new Set(["intro", "encounter", "feedback", "transition", "final-challenge"]);

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

function assert(condition, path, message) {
  if (!condition) throw new ValidationError(`${path}: ${message}`);
}

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validId(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]*$/.test(value);
}

function uniqueIds(items, path) {
  const seen = new Set();
  for (const item of items) {
    assert(validId(item.id), `${path}.id`, "must use lowercase letters, numbers, and hyphens");
    assert(!seen.has(item.id), `${path}.${item.id}`, "duplicate id");
    seen.add(item.id);
  }
  return seen;
}

function validateFinding(finding, path) {
  assert(isObject(finding), path, "must be an object");
  assert(validId(finding.id), `${path}.id`, "is invalid");
  assert(isText(finding.title), `${path}.title`, "is required");
  assert(isText(finding.text), `${path}.text`, "is required");
}

function validateAction(action, path, findingIds) {
  assert(isObject(action), path, "must be an object");
  assert(validId(action.id), `${path}.id`, "is invalid");
  assert(isText(action.label), `${path}.label`, "is required");
  assert(findingIds.has(action.findingId), `${path}.findingId`, "must reference a finding");
}

function validateSpecimen(specimen, path) {
  assert(isObject(specimen), path, "must be an object");
  assert(validId(specimen.id), `${path}.id`, "is invalid");
  assert(
    specimen.assetPath === null || isText(specimen.assetPath),
    `${path}.assetPath`,
    "must be a public path or null",
  );
  assert(isText(specimen.modality), `${path}.modality`, "is required");
  assert(isText(specimen.alt), `${path}.alt`, "is required and must remain answer-neutral");
  assert(isText(specimen.revealStage), `${path}.revealStage`, "is required");
  assert(Array.isArray(specimen.annotations), `${path}.annotations`, "must be an array");
}

function validateChallenge(challenge, path) {
  assert(isObject(challenge), path, "must be an object");
  assert(validId(challenge.id), `${path}.id`, "is invalid");
  assert(["choice", "sequence", "morphology"].includes(challenge.type), `${path}.type`, "is unsupported");
  assert(isText(challenge.prompt), `${path}.prompt`, "is required");
  assert(Array.isArray(challenge.options) && challenge.options.length >= 2, `${path}.options`, "needs at least two options");

  const optionIds = uniqueIds(challenge.options, `${path}.options`);
  for (const [index, option] of challenge.options.entries()) {
    assert(isText(option.label), `${path}.options[${index}].label`, "is required");
    assert(option.distractorExplanation === undefined || isText(option.distractorExplanation),
      `${path}.options[${index}].distractorExplanation`, "must be nonempty text");
  }

  if (challenge.type === "sequence") {
    assert(Array.isArray(challenge.correct), `${path}.correct`, "must be an ordered array");
    assert(challenge.correct.length === optionIds.size, `${path}.correct`, "must include each option once");
    assert(
      challenge.correct.every((id) => optionIds.has(id)) && new Set(challenge.correct).size === optionIds.size,
      `${path}.correct`,
      "contains an invalid or duplicate option",
    );
  } else {
    assert(optionIds.has(challenge.correct), `${path}.correct`, "must reference an option");
  }

  assert(isObject(challenge.feedback), `${path}.feedback`, "is required");
  assert(isText(challenge.feedback.correct), `${path}.feedback.correct`, "is required");
  assert(isText(challenge.feedback.incorrect), `${path}.feedback.incorrect`, "is required");
  assert(challenge.hint === null || isText(challenge.hint), `${path}.hint`, "must be text or null");
  assert(Number.isFinite(challenge.points) && challenge.points >= 0, `${path}.points`, "must be non-negative");
}

export function validateEncounter(encounter, path = "encounter") {
  assert(isObject(encounter), path, "must be an object");
  assert(validId(encounter.id), `${path}.id`, "is invalid");
  assert(isText(encounter.title), `${path}.title`, "is required");
  assert(isText(encounter.vignette), `${path}.vignette`, "is required");
  assert(encounter.patientCaption === undefined || isText(encounter.patientCaption), `${path}.patientCaption`, "must be text");
  assert(Array.isArray(encounter.sourceRefs), path + ".sourceRefs", "must be an array");
  assert(isText(encounter.reviewStatus), path + ".reviewStatus", "is required");
  if (encounter.clinical !== undefined) {
    validateClinical(encounter.clinical, path + ".clinical", assert);
    return encounter;
  }

  assert(Array.isArray(encounter.findings), `${path}.findings`, "must be an array");
  assert(Array.isArray(encounter.actions), `${path}.actions`, "must be an array");
  assert(Array.isArray(encounter.specimens), `${path}.specimens`, "must be an array");
  assert(Array.isArray(encounter.challenges) && encounter.challenges.length > 0, `${path}.challenges`, "needs a challenge");
  assert(encounter.codexEntry === null || isObject(encounter.codexEntry), `${path}.codexEntry`, "must be an object or null");

  encounter.findings.forEach((item, index) => validateFinding(item, `${path}.findings[${index}]`));
  const findingIds = uniqueIds(encounter.findings, `${path}.findings`);
  encounter.actions.forEach((item, index) => validateAction(item, `${path}.actions[${index}]`, findingIds));
  uniqueIds(encounter.actions, `${path}.actions`);
  encounter.specimens.forEach((item, index) => validateSpecimen(item, `${path}.specimens[${index}]`));
  uniqueIds(encounter.specimens, `${path}.specimens`);
  encounter.challenges.forEach((item, index) => validateChallenge(item, `${path}.challenges[${index}]`));
  uniqueIds(encounter.challenges, `${path}.challenges`);
  return encounter;
}

export function validateEpisode(episode, path = "episode") {
  assert(isObject(episode), path, "must be an object");
  assert(validId(episode.id), `${path}.id`, "is invalid");
  assert(isText(episode.title), `${path}.title`, "is required");
  assert(isText(episode.block), `${path}.block`, "is required");
  assert(Number.isInteger(episode.week) && episode.week > 0, `${path}.week`, "must be a positive integer");
  assert(isText(episode.intro), `${path}.intro`, "is required");
  if (episode.introScene !== undefined) {
    assert(isObject(episode.introScene), path + ".introScene", "must be a scene object");
    for (const field of ["art", "location", "speaker", "portrait"]) {
      assert(isText(episode.introScene[field]), path + ".introScene." + field, "is required");
    }
  }
  assert(isText(episode.transition), `${path}.transition`, "is required");
  assert(isObject(episode.debrief), `${path}.debrief`, "must be an object");
  if (episode.debrief.comparison !== undefined) {
    const { comparison } = episode.debrief;
    assert(isObject(comparison), path + ".debrief.comparison", "must be an object");
    for (const field of ["prompt", "explanation"]) {
      assert(isText(comparison[field]), path + ".debrief.comparison." + field, "is required");
    }
  }
  assert(isText(episode.debrief.summary), `${path}.debrief.summary`, "is required");
  assert(Array.isArray(episode.debrief.sources), `${path}.debrief.sources`, "must be an array");
  assert(episode.debrief.reviewDate === null || isText(episode.debrief.reviewDate), `${path}.debrief.reviewDate`, "must be text or null");
  assert(isText(episode.releaseStatus), `${path}.releaseStatus`, "is required");
  assert(Array.isArray(episode.encounters) && episode.encounters.length > 0, `${path}.encounters`, "needs at least one encounter");
  episode.encounters.forEach((item, index) => validateEncounter(item, `${path}.encounters[${index}]`));
  uniqueIds(episode.encounters, `${path}.encounters`);
  const challengeCase = episode.debrief.comparison?.challengeCaseId;
  if (challengeCase !== undefined) {
    assert(episode.encounters.some(item => item.id === challengeCase),
      path + ".debrief.comparison.challengeCaseId", "must reference a patient in this week");
  }
  return episode;
}

export function validateContentBundle(bundle) {
  assert(isObject(bundle), "content", "must be an object");
  assert(bundle.schemaVersion === 1, "content.schemaVersion", "is unsupported");
  assert(Array.isArray(bundle.episodes), "content.episodes", "must be an array");
  assert(Array.isArray(bundle.campaign) && bundle.campaign.length === 7, "content.campaign", "must contain seven slots");

  bundle.episodes.forEach((episode, index) => validateEpisode(episode, `content.episodes[${index}]`));
  const episodeIds = uniqueIds(bundle.episodes, "content.episodes");
  const slots = new Set();
  for (const [index, slot] of bundle.campaign.entries()) {
    const path = `content.campaign[${index}]`;
    assert(isObject(slot), path, "must be an object");
    assert(Number.isInteger(slot.slot) && slot.slot >= 1 && slot.slot <= 7, `${path}.slot`, "must be 1–7");
    assert(!slots.has(slot.slot), `${path}.slot`, "is duplicated");
    slots.add(slot.slot);
    assert(isText(slot.title), `${path}.title`, "is required");
    assert(["available", "coming-soon"].includes(slot.status), `${path}.status`, "is unsupported");
    if (slot.position !== undefined) {
      assert(isObject(slot.position), `${path}.position`, "must be an object");
      for (const axis of ["x", "y"]) {
        const value = slot.position[axis];
        assert(Number.isFinite(value) && value >= 0 && value <= 100, `${path}.position.${axis}`, "must be a percentage from 0 to 100");
      }
    }
    if (slot.status === "available") {
      assert(episodeIds.has(slot.episodeId), `${path}.episodeId`, "must reference an episode");
    } else {
      assert(slot.episodeId === null, `${path}.episodeId`, "must be null until release");
    }
  }
  return bundle;
}

function optionIsCorrect(challenge, optionId) {
  return challenge.type !== "sequence" && challenge.correct === optionId;
}

// Weeks 2–7 originally shared one Final Challenge ID. Both the save key
// and the replacement ID must match before carrying over a locked answer.
const renamedFinals = Object.freeze({
  "week-02:week-02-patient-a": "anc-among-blasts",
  "week-02:week-02-patient-b": "spontaneous-tumor-lysis",
  "week-03:week-03-patient-a": "adamts13-microthrombi",
  "week-03:week-03-patient-b": "repeat-malaria-smears",
  "week-04:week-04-patient-a": "maternal-igg-transfer",
  "week-04:week-04-patient-b": "viral-and-renal-response",
  "week-05:week-05-patient-a": "source-of-pigmenturia",
  "week-05:week-05-patient-b": "infected-obstruction",
  "week-06:week-06-patient-a": "recurrent-glomerular-inflammation",
  "week-06:week-06-patient-b": "nonalbumin-proteinuria",
  "week-07:week-07-patient-a": "early-leptospirosis-testing",
  "week-07:week-07-patient-b": "graft-nephron-preservation"
});

function restoreCase(config, saved, key) {
  const final = saved?.finalChallenge;
  if (final?.id === "placeholder-challenge" && config.finalChallenge &&
      renamedFinals[key] === config.finalChallenge.id) {
    // Restore through normal grading so unknown choices and saved XP are never trusted.
    saved = { ...saved, finalChallenge: { ...final, id: config.finalChallenge.id } };
  }
  return restoreClinicalProgress(config, saved);
}

export class GameEngine {
  constructor(bundle, persistedState = null, chapterRelease = null) {
    this.bundle = validateContentBundle(bundle);
    this.episodes = new Map(bundle.episodes.map((episode) => [episode.id, episode]));
    this.chapterRelease = { ...chapterRelease };
    this.listeners = new Set();
    this.state = hydrateState(persistedState);
    this.restoreClinicalSaves();
    this.reconcile();
    if (persistedState && !Array.isArray(persistedState.achievements)) this.recoverAchievements();
  }

  recoverAchievements() {
    const completed = new Set(this.state.completedEncounters);
    const cases = new Map();
    for (const episode of this.episodes.values()) {
      if (!CHAPTER_IDS.includes(episode.id)) continue;
      const current = this.state.currentEpisodeId === episode.id ? this.state : this.state.parkedEpisodes?.[episode.id];
      for (const [index, encounter] of episode.encounters.entries()) {
        if (encounter.clinical?.mode !== "clinical") continue;
        const progress = this.clinicalProgress(episode, encounter);
        if (progress.completedEver) completed.add(encounter.id);
        const active = current?.encounterIndex === index && ["encounter", "feedback", "final-challenge"].includes(current.screen);
        cases.set(encounter.id, { episodeId: episode.id, config: encounter.clinical, progress, active });
      }
    }
    for (const id of completed) {
      const record = cases.get(id);
      if (record) awardCaseAchievements(this.state, record.episodeId, record.config, record.progress,
        !record.active && canCompleteClinical(record.config, record.progress));
    }
    for (const { episodeId, progress } of cases.values()) awardChallengeAchievement(this.state, episodeId, progress.finalChallenge);
    for (const episodeId of this.state.completedEpisodes) awardChapterAchievement(this.state, episodeId);
  }

  restoreClinicalSaves() {
    if (!this.state.clinical) return;
    const saved = this.state.clinical;
    for (const episode of this.episodes.values()) {
      for (const encounter of episode.encounters) {
        const key = encounterKey(episode.id, encounter.id);
        if (encounter.clinical && Object.hasOwn(saved, key)) {
          this.state.clinical[key] = restoreCase(encounter.clinical, saved[key], key);
        }
      }
    }
  }

  reconcile() {
    const episode = this.episodes.get(this.state.currentEpisodeId);
    if (!episode || !this.canOpenEpisode(episode.id)) {
      this.parkCurrentEpisode();
      if (ACTIVE_SCREENS.has(this.state.screen) || this.state.screen === "end") {
        this.state.screen = "campaign";
      }
      this.state.currentEpisodeId = null;
      this.state.encounterIndex = 0;
      this.state.feedback = null;
      return;
    }

    if (this.state.encounterIndex >= episode.encounters.length) {
      this.state.encounterIndex = episode.encounters.length - 1;
    }
    if (this.state.screen === "intro" && !episode.introScene) this.state.screen = "encounter";
    if (this.state.screen === "final-challenge" && !this.currentEncounter()?.clinical?.finalChallenge) {
      this.state.screen = "encounter";
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(event) {
    for (const listener of this.listeners) listener(this.state, event);
  }

  currentEpisode() {
    return this.episodes.get(this.state.currentEpisodeId) ?? null;
  }

  currentEncounter() {
    return this.currentEpisode()?.encounters[this.state.encounterIndex] ?? null;
  }

  clinicalProgress(episode = this.currentEpisode(), encounter = this.currentEncounter()) {
    if (!episode || !encounter?.clinical) return null;
    return this.state.clinical?.[encounterKey(episode.id, encounter.id)] ?? createClinicalProgress(encounter.clinical);
  }

  unlockedCodex() {
    const entries = [];
    for (const episode of this.episodes.values()) {
      for (const encounter of episode.encounters) {
        const progress = this.state.clinical?.[encounterKey(episode.id, encounter.id)];
        if (encounter.clinical?.codex && progress?.completedEver) {
          entries.push({ episode, encounter, config: encounter.clinical });
        }
      }
    }
    return entries;
  }

  canResumeEpisode(episodeId) {
    return Boolean(this.canOpenEpisode(episodeId) && (
      (this.state.currentEpisodeId === episodeId && ACTIVE_SCREENS.has(this.state.screen)) ||
      ACTIVE_SCREENS.has(this.state.parkedEpisodes?.[episodeId]?.screen)
    ));
  }

  canOpenEpisode(id) {
    const episode = this.episodes.get(id);
    if (!episode) return false;
    if (CHAPTER_IDS.includes(id) && this.chapterRelease[id] !== true) return false;
    return episode.releaseStatus === "synthetic-demo" ||
      this.bundle.campaign.some((slot) => slot.episodeId === id && slot.status === "available");
  }

  parkCurrentEpisode() {
    if (!this.state.currentEpisodeId || !ACTIVE_SCREENS.has(this.state.screen)) return;
    this.state.parkedEpisodes ??= {};
    this.state.parkedEpisodes[this.state.currentEpisodeId] = {
      screen: this.state.screen, encounterIndex: this.state.encounterIndex, feedback: this.state.feedback,
    };
  }

  startEpisode(episode) {
    if (!this.canOpenEpisode(episode.id)) return false;
    if (this.state.currentEpisodeId === episode.id && ACTIVE_SCREENS.has(this.state.screen)) return false;
    this.parkCurrentEpisode();
    const snapshot = this.state.parkedEpisodes?.[episode.id];
    if (snapshot) delete this.state.parkedEpisodes[episode.id];
    this.state.currentEpisodeId = episode.id;
    this.state.encounterIndex = snapshot?.encounterIndex ?? 0;
    this.state.screen = snapshot?.screen ?? (episode.introScene ? "intro" : "encounter");
    this.state.feedback = snapshot?.feedback ?? null;
    if (!snapshot) {
      for (const encounter of episode.encounters) {
        const key = encounterKey(episode.id, encounter.id);
        const prior = this.state.clinical?.[key];
        if (!prior || !encounter.clinical) continue;
        this.state.clinical[key] = {
          ...createClinicalProgress(encounter.clinical),
          scores: prior.scores, completedEver: prior.completedEver, differential: prior.differential, notes: prior.notes,
          finalChallenge: prior.finalChallenge,
        };
      }
    }
    this.reconcile();
    return true;
  }

  advanceEncounter() {
    const episode = this.currentEpisode();
    const encounter = this.currentEncounter();
    if (!episode || !encounter) return false;
    if (!this.state.completedEncounters.includes(encounter.id)) this.state.completedEncounters.push(encounter.id);
    awardCaseAchievements(this.state, episode.id, encounter.clinical, this.clinicalProgress(episode, encounter));
    if (this.state.encounterIndex < episode.encounters.length - 1) {
      this.state.encounterIndex += 1;
      this.state.screen = "transition";
    } else {
      if (!this.state.completedEpisodes.includes(episode.id)) this.state.completedEpisodes.push(episode.id);
      awardChapterAchievement(this.state, episode.id);
      this.state.screen = "end";
    }
    this.state.feedback = null;
    return true;
  }

  dispatch(action) {
    let changed = false;

    switch (action.type) {
      case "OPEN_CAMPAIGN":
        this.parkCurrentEpisode();
        this.state.screen = "campaign";
        this.state.feedback = null;
        changed = true;
        break;

      case "START_EPISODE": {
        const episode = this.episodes.get(action.episodeId);
        if (episode) changed = this.startEpisode(episode);
        break;
      }

      case "CLINICAL": {
        const episode = this.currentEpisode();
        const encounter = this.currentEncounter();
        if (this.state.screen !== "encounter" || !encounter?.clinical) break;
        const progress = this.clinicalProgress(episode, encounter);
        const config = encounter.clinical;
        if (action.kind === "complete" && config.teachingSequence && !progress.teaching?.masteryStarted) break;
        const hasFinal = action.kind === "complete" && config.finalChallenge && !action.rankedFinished;
        if (hasFinal ? !canCompleteClinical(config, progress) : !applyClinicalAction(config, progress, action)) break;
        this.state.clinical ??= {};
        this.state.clinical[encounterKey(episode.id, encounter.id)] = progress;
        if (hasFinal) {
          this.state.screen = "final-challenge";
          changed = true;
        } else changed = action.kind !== "complete" || this.advanceEncounter();
        break;
      }

      case "PRACTICE_CHALLENGE": {
        if (this.state.screen !== "final-challenge") break;
        const config = this.currentEncounter()?.clinical;
        const progress = this.clinicalProgress();
        if (!config?.finalChallenge || !progress || !canCompleteClinical(config, progress)) break;
        if (action.kind === "lock" && !progress.finalChallenge) {
          const result = lockPracticeChallenge(config, action.answer);
          if (!result) break;
          progress.finalChallenge = result;
          awardChallengeAchievement(this.state, this.state.currentEpisodeId, result);
          changed = true;
        } else if (action.kind === "continue" && progress.finalChallenge) {
          progress.completedEver = true;
          changed = this.advanceEncounter();
        }
        break;
      }

      case "SET_NICKNAME": {
        const name = nickname(action.value);
        if (!name) break;
        this.state.nickname = name;
        this.state.welcomeComplete ??= false;
        changed = true;
        break;
      }

      case "COMPLETE_WELCOME":
        if (this.state.nickname && !this.state.welcomeComplete) {
          this.state.welcomeComplete = true;
          changed = true;
        }
        break;

      case "REVEAL_FINDING": {
        if (this.state.screen !== "encounter") break;
        const episode = this.currentEpisode();
        const encounter = this.currentEncounter();
        const selectedAction = encounter?.actions.find((item) => item.id === action.actionId);
        const finding = encounter?.findings.find((item) => item.id === selectedAction?.findingId);
        if (!episode || !encounter || !finding) break;

        const key = findingKey(encounter.id, finding.id);
        if (this.state.revealedFindings[key]) break;
        this.state.revealedFindings[key] = true;
        this.state.notebook.push({
          id: `${episode.id}:${key}`,
          episodeId: episode.id,
          encounterId: encounter.id,
          heading: finding.title,
          text: finding.text,
        });
        changed = true;
        break;
      }

      case "SUBMIT_ANSWER": {
        if (this.state.screen !== "encounter") break;
        const encounter = this.currentEncounter();
        const challenge = encounter?.challenges.find((item) => item.id === action.challengeId);
        const option = challenge?.options.find((item) => item.id === action.optionId);
        if (!encounter || !challenge || !option || challenge.type === "sequence") break;
        const key = attemptKey(encounter.id, challenge.id);
        const attempts = Number(this.state.attempts[key] ?? 0) + 1;
        const correct = optionIsCorrect(challenge, option.id);
        this.state.attempts[key] = attempts;
        this.state.feedback = {
          challengeId: challenge.id,
          optionId: option.id,
          correct,
          message: correct ? challenge.feedback.correct : challenge.feedback.incorrect,
          attempts,
        };
        this.state.screen = "feedback";
        changed = true;
        break;
      }

      case "RETRY":
        if (this.state.screen === "feedback" && this.state.feedback?.correct === false) {
          this.state.screen = "encounter";
          this.state.feedback = null;
          changed = true;
        }
        break;

      case "CONTINUE": {
        if (this.state.screen !== "feedback" || this.state.feedback?.correct !== true) break;
        changed = this.advanceEncounter();
        break;
      }

      case "CONTINUE_TRANSITION":
        if (this.state.screen === "transition") {
          this.state.screen = "encounter";
          changed = true;
        }
        break;

      case "CONTINUE_INTRO":
        if (this.state.screen === "intro") {
          this.state.screen = "encounter";
          changed = true;
        }
        break;

      case "SET_TEXT_SCALE": {
        const scale = Number(action.scale);
        if ([0.9, 1, 1.1, 1.2].includes(scale)) {
          this.state.settings.textScale = scale;
          changed = true;
        }
        break;
      }

      case "SET_TYPEWRITER":
        if (typeof action.enabled === "boolean") {
          this.state.settings.typewriter = action.enabled;
          changed = true;
        }
        break;

      case "RESET":
        this.state = createInitialState();
        changed = true;
        break;

      default:
        break;
    }

    if (changed) this.notify(action);
    return changed;
  }
}
