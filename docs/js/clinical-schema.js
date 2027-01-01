export const INVESTIGATION_CATEGORIES = Object.freeze({
  intake: "Chief complaint and vital signs",
  present: "History of present illness",
  past: "Past medical history",
  medication: "Medication history",
  family: "Family history",
  social: "Social and exposure history",
  exam: "Physical examination",
  labs: "Laboratory studies",
  imaging: "Microscopy and diagnostic imaging",
});

export const CHALLENGE_TYPES = Object.freeze({
  single: "Single best answer",
  multi: "Multiple select",
  image: "Image interpretation",
  sequence: "Pathophysiology sequence",
  matching: "Matching",
  laboratory: "Laboratory interpretation",
  management: "Management decision",
});

export const CODEX_SECTIONS = Object.freeze({
  overview: "Overview",
  pathophysiology: "Pathophysiology",
  presentation: "Presentation",
  labs: "Hallmark findings",
  criteria: "Diagnostic criteria",
  treatment: "Treatment principles",
  takeaways: "Key takeaways",
});

export const isRecord = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function validateClinical(config, path, assert) {
  const check = (condition, field, message) => assert(condition, path + "." + field, message);
  const object = (value, field) => check(isRecord(value), field, "must be an object");
  const text = (value, field) => check(typeof value === "string" && value.trim().length > 0, field, "must be nonempty text");
  const optionalText = (value, field) => { if (value !== undefined) text(value, field); };
  const list = (value, field) => check(Array.isArray(value), field, "must be an array");
  const id = (value, field) => check(typeof value === "string" && /^[a-z][a-z0-9-]*$/.test(value), field, "must be a lowercase ID");
  const strings = (value, field, required = false) => {
    list(value, field);
    if (required) check(value.length > 0, field, "requires at least one item");
    value.forEach((item, index) => text(item, field + "[" + index + "]"));
  };
  function index(items, field) {
    list(items, field);
    const entries = new Map();
    items.forEach((item, position) => {
      const location = field + "[" + position + "]";
      object(item, location);
      id(item.id, location + ".id");
      check(!entries.has(item.id), location + ".id", "duplicate ID " + item.id);
      entries.set(item.id, item);
    });
    return entries;
  }
  function references(values, entries, field) {
    if (values === undefined) return;
    list(values, field);
    check(new Set(values).size === values.length, field, "contains a duplicate reference");
    values.forEach((value, position) => check(entries.has(value), field + "[" + position + "]", "unknown reference " + value));
  }

  object(config, "clinical");
  check(["training", "clinical"].includes(config.mode), "mode", "must be training or clinical");
  optionalText(config.labNote, "labNote");
  object(config.dialogue, "dialogue");
  const nodes = index(config.dialogue.nodes, "dialogue.nodes");
  check(nodes.has(config.dialogue.start), "dialogue.start", "must reference a dialogue node");
  const choices = new Map();
  for (const [nodeId, node] of nodes) {
    const field = "dialogue.nodes." + nodeId;
    text(node.speaker, field + ".speaker");
    text(node.text, field + ".text");
    optionalText(node.portrait, field + ".portrait");
    optionalText(node.art, field + ".art");
    optionalText(node.location, field + ".location");
    const topics = index(node.choices, field + ".choices");
    check(topics.size <= 8, field + ".choices", "supports up to eight numbered choices");
    for (const [choiceId, choice] of topics) {
      const topic = field + ".choices." + choiceId;
      check(!choices.has(choiceId), topic + ".id", "choice IDs must be unique throughout the encounter");
      choices.set(choiceId, choice);
      text(choice.label, topic + ".label");
      check(nodes.has(choice.to), topic + ".to", "must reference a dialogue node");
    }
  }

  const investigations = index(config.investigations, "investigations");
  const findings = index(config.findings, "findings");
  const tests = index(config.tests, "tests");
  const specimens = index(config.specimens, "specimens");
  const exercises = index(config.challenges, "challenges");
  object(config.diagnosis, "diagnosis");
  id(config.diagnosis.id, "diagnosis.id");
  check(!exercises.has(config.diagnosis.id), "diagnosis.id", "must differ from challenge IDs");
  check(config.diagnosis.type === "single", "diagnosis.type", "must be single");
  const assessments = new Map([[config.diagnosis.id, config.diagnosis], ...exercises]);
  if (config.finalChallenge !== undefined) {
    const challenge = config.finalChallenge;
    object(challenge, "finalChallenge");
    id(challenge.id, "finalChallenge.id");
    check(!assessments.has(challenge.id), "finalChallenge.id", "must differ from core assessment IDs");
    text(challenge.prompt, "finalChallenge.prompt");
    text(challenge.explanation, "finalChallenge.explanation");
    const options = index(challenge.choices, "finalChallenge.choices");
    check(options.size >= 2 && options.size <= 8, "finalChallenge.choices", "requires two to eight options");
    for (const [key, choice] of options) {
      text(choice.label, "finalChallenge.choices." + key + ".label");
      optionalText(choice.distractorExplanation, "finalChallenge.choices." + key + ".distractorExplanation");
    }
    check(options.has(challenge.correct), "finalChallenge.correct", "must reference a choice");
    check(challenge.bonusXp === undefined ||
      (Number.isSafeInteger(challenge.bonusXp) && challenge.bonusXp >= 0 && challenge.bonusXp <= 1000),
    "finalChallenge.bonusXp", "must be an integer from 0 to 1000");
  }
  const sources = { node: nodes, choice: choices, investigation: investigations, pass: assessments, attempt: assessments };

  function conditions(values, field) {
    if (values === undefined) return;
    strings(values, field);
    check(new Set(values).size === values.length, field, "contains duplicate conditions");
    for (const value of values) {
      const match = /^(node|choice|investigation|pass|attempt):([a-z][a-z0-9-]*)$/.exec(value);
      check(match && sources[match[1]].has(match[2]), field, "unknown condition " + value);
    }
  }
  function evidenceConditions(values, field) {
    conditions(values, field);
    check(!(values ?? []).some((condition) => /^(pass|attempt):/.test(condition)),
      field, "must use evidence available before grading");
  }
  function teachingCard(card, field) {
    object(card, field);
    text(card.title, field + ".title");
    optionalText(card.recap, field + ".recap");
    references(card.findingIds, findings, field + ".findingIds");
    references(card.testIds, tests, field + ".testIds");
    check(card.specimenId === undefined || specimens.has(card.specimenId), field + ".specimenId", "must reference a specimen");
  }
  function teachingChoices(question, field) {
    text(question.prompt, field + ".prompt");
    const responses = index(question.choices, field + ".choices");
    check(responses.size >= 2 && responses.size <= 8, field + ".choices", "requires two to eight choices");
    for (const [key, choice] of responses) {
      text(choice.label, field + ".choices." + key + ".label");
      text(choice.feedback, field + ".choices." + key + ".feedback");
    }
    check(responses.has(question.correct), field + ".correct", "must reference a choice");
  }

  if (config.teachingSequence !== undefined) {
    const teaching = config.teachingSequence;
    object(teaching, "teachingSequence");
    id(teaching.id, "teachingSequence.id");
    optionalText(teaching.handoffPrompt, "teachingSequence.handoffPrompt");
    check((teaching.observation === undefined) !== (teaching.activity === undefined),
      "teachingSequence", "requires either an observation or a chart activity");
    if (teaching.activity !== undefined) {
      const field = "teachingSequence.activity";
      const activity = teaching.activity;
      object(activity, field);
      text(activity.title, field + ".title");
      text(activity.preparation, field + ".preparation");
      evidenceConditions(activity.requires, field + ".requires");
      if (activity.cards !== undefined) {
        list(activity.cards, field + ".cards");
        activity.cards.forEach((card, i) => teachingCard(card, field + ".cards[" + i + "]"));
      }
    } else {
      const field = "teachingSequence.observation";
      const observation = teaching.observation;
      object(observation, field);
      check(specimens.has(observation.specimenId), field + ".specimenId", "must reference a specimen");
      teachingChoices(observation, field);
      text(observation.visualDescription, field + ".visualDescription");
      object(observation.highlight, field + ".highlight");
      for (const axis of ["x", "y"]) {
        const value = observation.highlight[axis];
        check(Number.isFinite(value) && value >= 0 && value <= 1, field + ".highlight." + axis, "must be a normalized coordinate from 0 to 1");
      }
      text(observation.highlight.label, field + ".highlight.label");
      text(observation.highlight.description, field + ".highlight.description");
    }
    object(teaching.mentor, "teachingSequence.mentor");
    text(teaching.mentor.speaker, "teachingSequence.mentor.speaker");
    id(teaching.mentor.portrait, "teachingSequence.mentor.portrait");
    const steps = index(teaching.steps, "teachingSequence.steps");
    check(steps.size > 0, "teachingSequence.steps", "requires a teaching step");
    const questionIds = new Set();
    for (const [key, step] of steps) {
      const field = "teachingSequence.steps." + key;
      text(step.text, field + ".text");
      if (step.diagram !== undefined) strings(step.diagram, field + ".diagram", true);
      if (step.evidence !== undefined) teachingCard(step.evidence, field + ".evidence");
      if (step.questions !== undefined) {
        const questions = index(step.questions, field + ".questions");
        check(questions.size > 0, field + ".questions", "requires at least one question");
        for (const [questionId, question] of questions) {
          const questionField = field + ".questions." + questionId;
          check(!questionIds.has(questionId), questionField, "duplicate teaching question ID");
          questionIds.add(questionId);
          teachingChoices(question, questionField);
          optionalText(question.hint, questionField + ".hint");
        }
      }
    }
    object(teaching.synthesis, "teachingSequence.synthesis");
    text(teaching.synthesis.text, "teachingSequence.synthesis.text");
    if (teaching.observation || teaching.synthesis.timeline !== undefined) {
      const timeline = index(teaching.synthesis.timeline, "teachingSequence.synthesis.timeline");
      check(timeline.size > 0, "teachingSequence.synthesis.timeline", "requires a timeline entry");
      for (const [key, entry] of timeline) {
        text(entry.label, "teachingSequence.synthesis.timeline." + key + ".label");
        check(findings.has(entry.findingId), "teachingSequence.synthesis.timeline." + key + ".findingId", "must reference a finding");
      }
    }
    object(teaching.mastery, "teachingSequence.mastery");
    optionalText(teaching.mastery.preparation, "teachingSequence.mastery.preparation");
    evidenceConditions(teaching.mastery.requires, "teachingSequence.mastery.requires");
    const order = teaching.mastery.order;
    references(order, assessments, "teachingSequence.mastery.order");
    check(order?.length === assessments.size, "teachingSequence.mastery.order", "must list every core question exactly once");
    for (const [position, key] of order.entries()) {
      for (const requirement of assessments.get(key).requires ?? []) {
        const match = /^(?:pass|attempt):(.+)$/.exec(requirement);
        if (!match || !assessments.has(match[1])) continue;
        const prerequisite = assessments.get(match[1]);
        check(order.slice(0, position).includes(match[1]) && (!prerequisite.optional || prerequisite === config.diagnosis),
          "teachingSequence.mastery.order", key + " must follow its required question " + match[1]);
      }
    }
  }

  const dialogueInvestigations = new Set();
  for (const [nodeId, node] of nodes) {
    for (const choice of node.choices) {
      conditions(choice.requires, "dialogue.nodes." + nodeId + ".choices." + choice.id + ".requires");
      references(choice.recordInvestigationIds, investigations,
        "dialogue.nodes." + nodeId + ".choices." + choice.id + ".recordInvestigationIds");
      for (const id of choice.recordInvestigationIds ?? []) dialogueInvestigations.add(id);
    }
    conditions(node.requires, "dialogue.nodes." + nodeId + ".requires");
  }
  check(!nodes.get(config.dialogue.start).requires?.length, "dialogue.start", "the opening node must be available");

  for (const [key, finding] of findings) {
    text(finding.title, "findings." + key + ".title");
    text(finding.text, "findings." + key + ".text");
  }
  for (const [key, action] of investigations) {
    const field = "investigations." + key;
    text(action.label, field + ".label");
    check(action.dialogueOnly === undefined || typeof action.dialogueOnly === "boolean", field + ".dialogueOnly", "must be a boolean");
    if (action.dialogueOnly) {
      check(dialogueInvestigations.has(key), field + ".dialogueOnly", "must be linked from a dialogue choice");
      check(action.category !== "labs" && action.category !== "imaging", field + ".dialogueOnly", "cannot hide a lab or specimen request");
    }
    check(Object.hasOwn(INVESTIGATION_CATEGORIES, action.category), field + ".category", "unknown investigation category");
    conditions(action.requires, field + ".requires");
    references(action.findingIds, findings, field + ".findingIds");
    references(action.testIds, tests, field + ".testIds");
    references(action.specimenIds, specimens, field + ".specimenIds");
    check(action.findingIds?.length || action.testIds?.length || action.specimenIds?.length, field, "must reveal a finding, test, or specimen");
  }

  for (const [key, test] of tests) {
    const field = "tests." + key;
    text(test.label, field + ".label");
    optionalText(test.panel, field + ".panel");
    check(test.value === null || typeof test.value === "string" || Number.isFinite(test.value), field + ".value", "must be text, a number, or null");
    if (test.unit !== null) text(test.unit, field + ".unit");
    object(test.reference, field + ".reference");
    optionalText(test.reference.label, field + ".reference.label");
    const { low, high, label } = test.reference;
    for (const [bound, value] of Object.entries({ low, high })) {
      check(value === undefined || Number.isFinite(value), field + ".reference." + bound, "must be a number");
    }
    check(label || low !== undefined || high !== undefined, field + ".reference", "requires a label or a bound");
    check(low === undefined || high === undefined || low <= high, field + ".reference", "low must not exceed high");
    check(test.flag === undefined || ["low", "high", "abnormal", "normal"].includes(test.flag), field + ".flag", "unsupported result flag");
    conditions(test.requires, field + ".requires");
  }

  for (const [key, specimen] of specimens) {
    const field = "specimens." + key;
    text(specimen.title, field + ".title");
    text(specimen.alt, field + ".alt");
    text(specimen.modality, field + ".modality");
    text(specimen.attribution, field + ".attribution");
    const formats = config.mode === "training" ? "png|jpe?g|webp|avif|svg" : "png|jpe?g|webp|avif";
    check(typeof specimen.assetPath === "string" && new RegExp("^assets/specimens/[a-z0-9-]+\\.(?:" + formats + ")$").test(specimen.assetPath),
      field + ".assetPath", "must be a deployment-relative file under assets/specimens/");
    for (const dimension of ["width", "height"]) {
      check(Number.isInteger(specimen[dimension]) && specimen[dimension] > 0, field + "." + dimension, "must be a positive integer");
    }
    conditions(specimen.requires, field + ".requires");
    for (const role of ["annotations", "hotspots"]) {
      const markers = index(specimen[role] ?? [], field + "." + role);
      check(role !== "hotspots" || markers.size <= 8, field + ".hotspots", "supports up to eight hotspots");
      for (const [markerId, marker] of markers) {
        const markerPath = field + "." + role + "." + markerId;
        text(marker.label, markerPath + ".label");
        if (role === "hotspots") text(marker.description, markerPath + ".description");
        for (const axis of ["x", "y"]) {
          check(Number.isFinite(marker[axis]) && marker[axis] >= 0 && marker[axis] <= 1, markerPath + "." + axis, "must be a normalized coordinate from 0 to 1");
        }
        conditions(marker.requires, markerPath + ".requires");
        if (role === "annotations") {
          check(marker.ring === undefined || typeof marker.ring === "boolean", markerPath + ".ring", "must be a boolean");
          check(marker.requires?.some((condition) => /^(pass|attempt):/.test(condition)), markerPath + ".requires", "annotations need a post-answer condition");
        }
      }
    }
  }

  for (const [key, task] of assessments) {
    const field = key === config.diagnosis.id ? "diagnosis" : "challenges." + key;
    check(Object.hasOwn(CHALLENGE_TYPES, task.type), field + ".type", "unknown challenge type");
    text(task.title, field + ".title");
    text(task.prompt, field + ".prompt");
    text(task.explanation, field + ".explanation");
    strings(task.objectives, field + ".objectives", true);
    optionalText(task.hint, field + ".hint");
    optionalText(task.retryFeedback, field + ".retryFeedback");
    check(task.optional === undefined || typeof task.optional === "boolean", field + ".optional", "must be a boolean");
    check(task.mechanism === undefined || typeof task.mechanism === "boolean", field + ".mechanism", "must be a boolean");
    check(task.revealExplanation === undefined || ["correct", "attempt"].includes(task.revealExplanation), field + ".revealExplanation", "must be correct or attempt");
    check(Number.isSafeInteger(task.xp) && task.xp >= 0 && task.xp <= 1000, field + ".xp", "must be an integer from 0 to 1000");
    conditions(task.requires, field + ".requires");

    if (task.type === "image") {
      check(specimens.has(task.specimenId), field + ".specimenId", "must reference a specimen");
    }
    check(task.interaction === undefined || (task.type === "image" && task.interaction === "hotspot"),
      field + ".interaction", "only image challenges support hotspot interaction");
    const options = index(task.options, field + ".options");
    check(options.size >= 2 && options.size <= 8, field + ".options", "requires two to eight options");
    for (const [optionId, option] of options) {
      text(option.label, field + ".options." + optionId + ".label");
      optionalText(option.feedback, field + ".options." + optionId + ".feedback");
      optionalText(option.distractorExplanation, field + ".options." + optionId + ".distractorExplanation");
      if (key === config.diagnosis.id && optionId !== task.correct) text(option.feedback, field + ".options." + optionId + ".feedback");
    }
    if (task.interaction === "hotspot") {
      const markers = specimens.get(task.specimenId).hotspots ?? [];
      check(task.options.length === markers.length && task.options.every((option, i) =>
        option.id === markers[i].id && option.label === markers[i].label),
        field + ".options", "hotspot IDs and labels must match the specimen in shortcut order");
    }

    if (task.type === "matching") {
      const prompts = index(task.items, field + ".items");
      check(prompts.size >= 2 && prompts.size <= 8, field + ".items", "requires two to eight prompts");
      object(task.correct, field + ".correct");
      check(Object.keys(task.correct).length === prompts.size, field + ".correct", "must match every prompt");
      for (const [promptId, prompt] of prompts) {
        text(prompt.label, field + ".items." + promptId + ".label");
        check(Object.hasOwn(task.correct, promptId) && options.has(task.correct[promptId]), field + ".correct." + promptId, "must reference an option");
      }
    } else if (["multi", "sequence"].includes(task.type)) {
      list(task.correct, field + ".correct");
      references(task.correct, options, field + ".correct");
      const minimum = task.type === "sequence" ? options.size : 1;
      check(task.correct.length >= minimum, field + ".correct", "select the required options");
    } else {
      check(options.has(task.correct), field + ".correct", "must reference an option");
    }
  }

  if (config.caseQuestions !== undefined) {
    list(config.caseQuestions, "caseQuestions");
    const types = new Set();
    config.caseQuestions.forEach((item, i) => {
      const field = "caseQuestions[" + i + "]";
      object(item, field);
      check(["workup", "treatment", "prognosis"].includes(item.type), field + ".type", "unknown case question type");
      check(!types.has(item.type), field + ".type", "duplicate case question type");
      types.add(item.type);
      text(item.prompt, field + ".prompt");
      text(item.explanation, field + ".explanation");
    });
  }

  if (config.codex !== null) {
    object(config.codex, "codex");
    text(config.codex.title, "codex.title");
    optionalText(config.codex.illustration, "codex.illustration");
    for (const section of Object.keys(CODEX_SECTIONS)) text(config.codex[section], "codex." + section);
    if (config.codex.clinicalPearls !== undefined) strings(config.codex.clinicalPearls, "codex.clinicalPearls");
    references(config.codex.specimenIds, specimens, "codex.specimenIds");
    strings(config.codex.references, "codex.references", true);
  }
  return config;
}
