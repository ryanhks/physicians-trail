import { isRecord } from "./clinical-schema.js";
import { lockPracticeChallenge } from "./profile.js";

export const CLINICAL_TABS = Object.freeze({
  dialogue: "Dialogue",
  investigation: "Investigate",
  laboratory: "Lab",
  specimens: "Specimens",
  diagnosis: "Diagnosis",
  challenges: "Challenges",
});

export const CHART_LIMIT = 2000;
const CHART_FIELDS = new Set(["differential", "notes"]);
const teachingAnswered = (step, teaching) =>
  (step.questions ?? []).every(({ id }) => Object.hasOwn(teaching.responses ?? {}, id));

export function encounterKey(episodeId, encounterId) {
  return episodeId + ":" + encounterId;
}

export function assessments(config) {
  return [config.diagnosis, ...config.challenges];
}

export function isChoiceAssessment(task) {
  return ["single", "multi", "image", "laboratory", "management"].includes(task.type);
}

export function remainingPracticeXp(task, score) {
  if (score?.mastered) return 0;
  const misses = score?.wrongChoiceIds?.length ?? 0;
  return Math.max(0, task.xp - Math.round(task.xp / 4) * misses);
}

export function createClinicalProgress(config) {
  return {
    node: config.dialogue.start,
    visited: [config.dialogue.start],
    choices: [],
    investigated: [],
    tab: "dialogue",
    specimenId: null,
    challengeId: null,
    review: {},
    firstResponses: {},
    scores: {},
    ...(config.teachingSequence ? { teaching: { id: config.teachingSequence.id } } : {}),
    differential: "",
    notes: "",
    completedEver: false,
  };
}

function knownIds(value, source) {
  const ids = new Set(source.map((item) => item.id));
  return Array.isArray(value) ? [...new Set(value.filter((item) => ids.has(item)))] : [];
}

function incorrectChoices(task, ids) {
  const correct = Array.isArray(task.correct) ? task.correct : [task.correct];
  return ids.filter((id) => !correct.includes(id));
}

export function normalizeResponse(task, response) {
  const ids = new Set(task.options.map((option) => option.id));
  if (["multi", "sequence"].includes(task.type)) {
    if (!Array.isArray(response) || response.length === 0 || new Set(response).size !== response.length ||
        !response.every((id) => ids.has(id))) return null;
    if (task.type === "sequence" && response.length !== ids.size) return null;
    return [...response];
  }
  if (task.type === "matching") {
    if (!isRecord(response) || Object.keys(response).length !== task.items.length ||
        !task.items.every((item) => Object.hasOwn(response, item.id) && ids.has(response[item.id]))) return null;
    return Object.fromEntries(task.items.map((item) => [item.id, response[item.id]]));
  }
  return ids.has(response) ? response : null;
}

export function gradeAssessment(task, response) {
  if (task.type === "multi") return response.length === task.correct.length && response.every((id) => task.correct.includes(id));
  if (task.type === "sequence") return task.correct.every((id, index) => response[index] === id);
  if (task.type === "matching") return task.items.every(({ id }) => response[id] === task.correct[id]);
  return response === task.correct;
}

function restoreAssessmentResponse(task, response) {
  const normalized = normalizeResponse(task, response);
  if (normalized !== null) return normalized;

  // Carry forward credit for the retired matching questions without creating new submissions.
  if (task.type === "single" && isRecord(response) && Object.keys(response).length === 3) {
    if (task.id === "connect-evidence" && response["clue-1"] === "meaning-1" &&
        response["clue-2"] === "meaning-2" && response["clue-3"] === "meaning-3") return task.correct;
    if (task.id === "match-evidence" && response.interview === "flicker" &&
        response.panel === "low" && response.diagram === "gap") return task.correct;
  }

  if (task.type === "sequence" && task.options.length === 4 && Array.isArray(response) && response.length === 3) {
    const added = task.id === "mechanism" ? "step-4" : task.id === "trace-chain" ? "flicker" : null;
    const position = task.correct.indexOf(added);
    if (position >= 0 && !response.includes(added)) {
      // Keep the learner's original ordering when inserting the newly authored step.
      const expanded = [...response];
      expanded.splice(position, 0, added);
      return normalizeResponse(task, expanded);
    }
  }
  return null;
}

export function restoreClinicalProgress(config, saved) {
  const progress = createClinicalProgress(config);
  if (!isRecord(saved)) return progress;
  const nodes = config.dialogue.nodes;
  progress.visited = [...new Set([...progress.visited, ...knownIds(saved.visited, nodes)])];
  if (progress.visited.includes(saved.node)) progress.node = saved.node;
  progress.choices = knownIds(saved.choices, nodes.flatMap((node) => node.choices));
  progress.investigated = knownIds(saved.investigated, config.investigations);
  if (Object.hasOwn(CLINICAL_TABS, saved.tab)) progress.tab = saved.tab;
  if (config.specimens.some((item) => item.id === saved.specimenId)) progress.specimenId = saved.specimenId;
  const selectableTasks = config.teachingSequence ? assessments(config) : config.challenges;
  if (selectableTasks.some((item) => item.id === saved.challengeId)) progress.challengeId = saved.challengeId;
  for (const field of CHART_FIELDS) {
    if (typeof saved[field] === "string") progress[field] = saved[field].slice(0, CHART_LIMIT);
  }
  progress.completedEver = saved.completedEver === true;
  if (config.finalChallenge?.id === saved.finalChallenge?.id && saved.finalChallenge) {
    const result = lockPracticeChallenge(config, saved.finalChallenge.answer);
    if (result) progress.finalChallenge = result;
  }
  for (const task of assessments(config)) {
    const response = restoreAssessmentResponse(task, saved.review?.[task.id]?.response);
    if (response !== null) progress.review[task.id] = { response, correct: gradeAssessment(task, response) };
    const first = restoreAssessmentResponse(task, saved.firstResponses?.[task.id]);
    if (first !== null) progress.firstResponses[task.id] = first;
    const score = saved.scores?.[task.id];
    const savedAttempts = Number.isSafeInteger(score?.attempts) && score.attempts >= 1 ? score.attempts : 0;
    if (savedAttempts || response !== null) {
      const mastered = score?.mastered === true || progress.review[task.id]?.correct === true;
      const savedAward = score?.mastered === true && Number.isSafeInteger(score.xp) && score.xp >= 0;
      const wrongChoiceIds = isChoiceAssessment(task) ? incorrectChoices(task, knownIds(score?.wrongChoiceIds, task.options)) : [];
      progress.scores[task.id] = {
        attempts: savedAttempts || 1,
        firstCorrect: score?.firstCorrect === true,
        mastered,
        xp: mastered ? (savedAward ? score.xp : task.xp) : 0,
        ...(wrongChoiceIds.length ? { wrongChoiceIds } : {}),
      };
    }
  }
  const sequence = config.teachingSequence;
  if (sequence) {
    const teaching = saved.teaching;
    const chart = sequence.activity;
    if (saved.tab === "teaching" && chart) progress.tab = saved.tab;
    if (teaching?.id === sequence.id && !chart && !teaching.answer &&
        sequence.observation.choices.some(choice => choice.id === teaching.pendingObservation) &&
        availableSpecimens(config, progress).some(s => s.id === sequence.observation.specimenId)) {
      progress.teaching.pendingObservation = teaching.pendingObservation;
    }
    if (teaching?.id === sequence.id && (chart ? teaching.activityStarted === true :
      sequence.observation.choices.some(({ id }) => id === teaching.answer))) {
      const step = sequence.steps.find(({ id }) => id === teaching.stepId);
      // Legacy walkthroughs have no snapshot. Never infer one from later notes.
      if (teaching.handoff === null) progress.teaching.handoff = null;
      if (typeof teaching.handoff === "string" && teaching.handoff.trim()) {
        progress.teaching.handoff = teaching.handoff.slice(0, CHART_LIMIT).trim();
      }
      if (chart) progress.teaching.activityStarted = true;
      else progress.teaching.answer = teaching.answer;
      progress.teaching.responses = Object.fromEntries(sequence.steps.flatMap(({ questions = [] }) =>
        questions.filter((question) => question.choices.some(({ id }) => id === teaching.responses?.[question.id]))
          .map(({ id }) => [id, teaching.responses[id]])));
      const missing = sequence.steps.find((item) => !teachingAnswered(item, progress.teaching));
      // A pre-pilot save can have finished the earlier walkthrough before new teaching prompts existed.
      progress.teaching.walkthroughComplete = teaching.walkthroughComplete === true && (!missing || teaching.masteryStarted === true);
      const currentIndex = step ? sequence.steps.indexOf(step) : sequence.steps.length;
      const resume = missing && sequence.steps.indexOf(missing) < currentIndex && !progress.teaching.walkthroughComplete ? missing : step;
      progress.teaching.stepId = resume?.id ?? (progress.teaching.walkthroughComplete ? null : sequence.steps[0].id);
      if (progress.teaching.walkthroughComplete && teaching.masteryStarted === true) {
        progress.teaching.masteryStarted = true;
        if (!sequence.mastery.order.includes(progress.challengeId)) {
          progress.challengeId = masteryTask(config, progress).id;
        }
        if (saved.tab === "mastery") progress.tab = "mastery";
      }
    }
    if (["diagnosis", "challenges"].includes(progress.tab)) progress.tab = "dialogue";
  }
  return progress;
}

export function eligible(item, progress) {
  return (item.requires ?? []).every((requirement) => {
    const [kind, id] = requirement.split(":");
    switch (kind) {
      case "node": return progress.visited.includes(id);
      case "choice": return progress.choices.includes(id);
      case "investigation": return progress.investigated.includes(id);
      case "pass": return progress.review[id]?.correct === true;
      case "attempt": return Object.hasOwn(progress.review, id);
      default: return false;
    }
  });
}

export function unlockedTopic(config, progress, choice) {
  return eligible(choice, progress) && eligible(config.dialogue.nodes.find(({ id }) => id === choice.to), progress);
}

function discoveredIds(config, progress, property) {
  return new Set(config.investigations
    .filter((item) => progress.investigated.includes(item.id))
    .flatMap((item) => item[property] ?? []));
}

export function chartFindings(config, progress) {
  const recorded = new Set();
  const categories = new Map();
  for (const actionId of progress.investigated) {
    const action = config.investigations.find((item) => item.id === actionId);
    for (const findingId of action?.findingIds ?? []) {
      if (recorded.has(findingId)) continue;
      recorded.add(findingId);
      if (!categories.has(action.category)) categories.set(action.category, []);
      categories.get(action.category).push(config.findings.find((item) => item.id === findingId));
    }
  }
  return categories;
}

export function referenceLabel({ label, low, high }) {
  if (label) return label;
  if (low !== undefined && high !== undefined) return low + "–" + high;
  return low !== undefined ? "≥ " + low : "≤ " + high;
}

export function labResults(config, progress) {
  const discovered = discoveredIds(config, progress, "testIds");
  return config.tests.filter((test) => discovered.has(test.id)).map((test) => {
    const result = eligible(test, progress) ? test.value : null;
    let flag = "Pending";
    if (result !== null) {
      // A report or a pointer to an image carries no implied clinical interpretation.
      flag = test.flag ?? (typeof result === "number" ? "normal" : "reported");
      if (!test.flag && typeof result === "number") {
        if (result < test.reference.low) flag = "low";
        else if (result > test.reference.high) flag = "high";
      }
      flag = flag[0].toUpperCase() + flag.slice(1);
    }
    return { id: test.id, label: test.label, panel: test.panel ?? "Individual tests", result, unit: test.unit, reference: referenceLabel(test.reference), flag };
  });
}

export function availableSpecimens(config, progress) {
  const discovered = discoveredIds(config, progress, "specimenIds");
  return config.specimens.filter((item) => discovered.has(item.id) && eligible(item, progress));
}

export function availableTask(config, progress, task) {
  const sequence = config.teachingSequence;
  if (sequence && !progress.teaching?.masteryStarted) return false;
  return eligible(task, progress) &&
    (task.type !== "image" || availableSpecimens(config, progress).some(({ id }) => id === task.specimenId));
}

export function canStartMastery(config, progress) {
  const sequence = config.teachingSequence;
  return Boolean(sequence && progress.teaching?.walkthroughComplete && eligible(sequence.mastery, progress));
}

export function masteryTask(config, progress) {
  const order = config.teachingSequence?.mastery.order ?? [];
  const selected = order.includes(progress.challengeId) ? progress.challengeId :
    order.find((id) => !progress.review[id]?.correct) ?? order.at(-1);
  return assessments(config).find(({ id }) => id === selected);
}

function applyTeachingAction(config, progress, action) {
  const sequence = config.teachingSequence;
  const teaching = progress.teaching;
  if (!sequence || !teaching) return false;
  const activeTab = sequence.activity ? "teaching" : "specimens";
  const step = sequence.steps.find(({ id }) => id === teaching.stepId);
  switch (action.kind) {
    case "start-teaching":
    case "stage-observation":
    case "observe-smear": {
      if (progress.tab !== activeTab || teaching.activityStarted || teaching.answer) return false;
      if (action.kind === "start-teaching") {
        if (!sequence.activity || !eligible(sequence.activity, progress)) return false;
      } else {
        if (!sequence.observation ||
            !availableSpecimens(config, progress).some(s => s.id === sequence.observation.specimenId) ||
            !sequence.observation.choices.some(choice => choice.id === action.id)) return false;
        if (action.kind === "stage-observation") {
          if (!sequence.handoffPrompt || teaching.pendingObservation) return false;
          teaching.pendingObservation = action.id;
          return true;
        }
        if (teaching.pendingObservation && action.id !== teaching.pendingObservation) return false;
      }
      // Capture only explicit submissions, before any explanation becomes visible.
      if (action.handoff === "save") {
        if (!sequence.handoffPrompt || !progress.differential.trim()) return false;
        teaching.handoff = progress.differential.trim();
      } else if (action.handoff === "skip") {
        teaching.handoff = null;
      } else if (action.handoff !== undefined) return false;
      if (sequence.activity) teaching.activityStarted = true;
      else {
        teaching.answer = action.id;
        delete teaching.pendingObservation;
      }
      teaching.stepId = sequence.steps[0].id;
      return true;
    }
    case "teaching-answer": {
      const question = step?.questions?.find(({ id }) => id === action.id);
      if (progress.tab !== activeTab || !question || Object.hasOwn(teaching.responses ?? {}, action.id) ||
        !question.choices.some(({ id }) => id === action.response)) return false;
      (teaching.responses ??= {})[action.id] = action.response;
      return true;
    }
    case "teaching-next": {
      if (progress.tab !== activeTab || !step || action.id !== step.id || !teachingAnswered(step, teaching)) return false;
      const current = sequence.steps.indexOf(step);
      teaching.stepId = sequence.steps[current + 1]?.id ?? null;
      if (teaching.stepId === null) teaching.walkthroughComplete = true;
      return true;
    }
    case "teaching-review":
      if (progress.tab !== activeTab || !teaching.walkthroughComplete || teaching.stepId !== null) return false;
      teaching.stepId = sequence.steps[0].id;
      return true;
    case "start-mastery":
      if (progress.tab !== activeTab || teaching.masteryStarted || teaching.stepId !== null || !canStartMastery(config, progress)) return false;
      teaching.masteryStarted = true;
      progress.challengeId = null;
      progress.challengeId = masteryTask(config, progress).id;
      progress.tab = "mastery";
      return true;
    case "mastery-next": {
      const task = masteryTask(config, progress);
      if (!teaching.masteryStarted || progress.tab !== "mastery" || task?.id !== action.id ||
        (!task.optional && !progress.review[task.id]?.correct)) return false;
      const next = sequence.mastery.order[sequence.mastery.order.indexOf(task.id) + 1];
      if (!next) return false;
      progress.challengeId = next;
      return true;
    }
    default:
      return false;
  }
}

export function taskFeedback(task, review) {
  if (review.correct) return { explanation: task.explanation, options: [] };
  if (task.type === "sequence") {
    const index = review.response.findIndex((id, i) => task.correct[i] !== id);
    const step = task.options.find(option => option.id === review.response[index]);
    return {
      explanation: null,
      cue: "Recheck step " + (index + 1) + ". Which event must happen first for this step to occur?",
      options: step?.feedback ? [{ label: step.label, feedback: step.feedback }] : [],
    };
  }
  const selected = Array.isArray(review.response) ? review.response
    : isRecord(review.response) ? Object.values(review.response) : [review.response];
  return {
    explanation: task.revealExplanation === "attempt" ? task.explanation : null,
    cue: task.type === "multi" && selected.every(id => task.correct.includes(id))
      ? "Your selections fit so far. Check the remaining choices for another match." : null,
    options: task.options.filter((option) => option.feedback && selected.includes(option.id) &&
      (task.type !== "multi" || !task.correct.includes(option.id)))
      .map(({ label, feedback }) => ({ label, feedback })),
  };
}

export function canCompleteClinical(config, progress) {
  return assessments(config).every((task) =>
    (task.id !== config.diagnosis.id && task.optional === true) || progress.review[task.id]?.correct === true);
}

export function scoreSummary(progress) {
  const scores = Object.values(progress.scores);
  return {
    xp: scores.reduce((sum, score) => sum + score.xp, 0),
    attempted: scores.length,
    firstCorrect: scores.filter((score) => score.firstCorrect).length,
    mastered: scores.filter((score) => score.mastered).length,
  };
}

export function applyClinicalAction(config, progress, action) {
  switch (action.kind) {
    case "dialogue-choice": {
      const node = config.dialogue.nodes.find(({ id }) => id === progress.node);
      const choice = node?.choices.find(({ id }) => id === action.id);
      if (!choice || !unlockedTopic(config, progress, choice)) return false;
      if (!progress.choices.includes(choice.id)) progress.choices.push(choice.id);
      if (!progress.visited.includes(choice.to)) progress.visited.push(choice.to);
      progress.node = choice.to;
      for (const id of choice.recordInvestigationIds ?? []) {
        applyClinicalAction(config, progress, { kind: "investigate", id });
      }
      return true;
    }
    case "dialogue-topics":
      if (progress.node === config.dialogue.start) return false;
      progress.node = config.dialogue.start;
      return true;
    case "investigate": {
      const item = config.investigations.find(({ id }) => id === action.id);
      if (!item || progress.investigated.includes(item.id) || !eligible(item, progress)) return false;
      progress.investigated.push(item.id);
      if (item.specimenIds?.length && item.requires?.some(r => r.startsWith("pass:"))) {
        const added = availableSpecimens(config, progress).find(s => item.specimenIds.includes(s.id));
        if (added) progress.specimenId = added.id;
      }
      return true;
    }
    case "tab":
      if (progress.tab === action.id) return false;
      if (action.id === "mastery") {
        if (!config.teachingSequence || !progress.teaching?.masteryStarted) return false;
      } else if (action.id === "teaching") {
        if (!config.teachingSequence?.activity) return false;
      } else if (!Object.hasOwn(CLINICAL_TABS, action.id) ||
        (config.teachingSequence && ["diagnosis", "challenges"].includes(action.id))) return false;
      progress.tab = action.id;
      return true;
    case "specimen":
      if (!availableSpecimens(config, progress).some(({ id }) => id === action.id) || progress.specimenId === action.id) return false;
      progress.specimenId = action.id;
      return true;
    case "open-specimen":
      if (!availableSpecimens(config, progress).some(({ id }) => id === action.id)) return false;
      progress.tab = "specimens";
      progress.specimenId = action.id;
      if (!config.teachingSequence && config.challenges.some((task) => task.id === action.challengeId && task.specimenId === action.id)) {
        progress.challengeId = action.challengeId;
      }
      return true;
    case "challenge":
      if (config.teachingSequence || !config.challenges.some(({ id }) => id === action.id) || progress.challengeId === action.id) return false;
      progress.challengeId = action.id;
      return true;
    case "edit-chart":
      if (!CHART_FIELDS.has(action.field) || typeof action.value !== "string") return false;
      progress[action.field] = action.value.slice(0, CHART_LIMIT);
      return true;
    case "submit": {
      const task = assessments(config).find(({ id }) => id === action.id);
      if (!task || !availableTask(config, progress, task) || progress.review[task.id]?.correct) return false;
      if (config.teachingSequence && (progress.tab !== "mastery" || masteryTask(config, progress)?.id !== task.id)) return false;
      const response = normalizeResponse(task, action.response);
      if (response === null) return false;
      const correct = gradeAssessment(task, response);
      const prior = progress.scores[task.id];
      const mastered = correct || prior?.mastered === true;
      let wrongChoiceIds = prior?.wrongChoiceIds ?? [];
      if (!correct && !prior?.mastered && isChoiceAssessment(task)) {
        const selected = Array.isArray(response) ? response : [response];
        wrongChoiceIds = [...new Set([...wrongChoiceIds, ...incorrectChoices(task, selected)])];
      }
      if (!Object.hasOwn(progress.review, task.id)) progress.firstResponses[task.id] = response;
      progress.review[task.id] = { correct, response };
      progress.scores[task.id] = {
        attempts: (prior?.attempts ?? 0) + 1,
        firstCorrect: prior ? prior.firstCorrect : correct,
        mastered,
        xp: prior?.mastered ? prior.xp : correct ? remainingPracticeXp(task, prior) : 0,
        ...(wrongChoiceIds.length ? { wrongChoiceIds } : {}),
      };
      return true;
    }
    case "complete":
      if (!canCompleteClinical(config, progress)) return false;
      progress.completedEver = true;
      return true;
    default:
      return applyTeachingAction(config, progress, action);
  }
}

// The checklist is a projection of the current case, never a second progression gate.
export function investigationPlan(config, progress) {
  const sequence = config.teachingSequence;
  const required = new Set();
  const include = (source) => {
    for (const condition of source?.requires ?? []) {
      const [type, id] = condition.split(":");
      if (type !== "investigation" || required.has(id)) continue;
      required.add(id);
      include(config.investigations.find(item => item.id === id));
    }
  };
  include(sequence?.activity);
  include(sequence?.mastery);
  for (const task of assessments(config)) if (!task.optional) include(task);
  if (sequence?.observation) {
    const provider = config.investigations.find(item => item.specimenIds?.includes(sequence.observation.specimenId));
    if (provider) {
      required.add(provider.id);
      include(provider);
    }
  }

  const topics = config.dialogue.nodes.find(node => node.id === config.dialogue.start).choices;
  const items = config.investigations.map(item => {
    const topic = item.dialogueOnly && topics.find(choice => choice.recordInvestigationIds?.includes(item.id));
    const tab = item.dialogueOnly ? "dialogue" : item.category === "labs" ? "laboratory"
      : item.category === "imaging" ? "specimens" : "investigation";
    const ready = eligible(item, progress) && (!item.dialogueOnly || Boolean(topic && unlockedTopic(config, progress, topic)));
    const dependency = item.requires?.find(r => r.startsWith("investigation:") &&
      !progress.investigated.includes(r.split(":")[1]));
    return {
      item, tab, ready, required: required.has(item.id), done: progress.investigated.includes(item.id),
      focusKey: topic ? "topic-" + topic.id : "investigate-" + item.id,
      blocker: dependency && config.investigations.find(i => i.id === dependency.split(":")[1])?.label,
    };
  });
  const core = items.filter(entry => entry.required);
  const extra = items.filter(entry => !entry.required && (entry.done || entry.ready));
  const next = core.find(entry => !entry.done && entry.ready);
  const completed = core.filter(entry => entry.done).length;
  return { core, extra, next, completed };
}
