import { assessmentForm } from "./assessment-ui.js";
import { displaySpeaker } from "./art.js";
import { CHART_LIMIT, availableSpecimens, availableTask, canCompleteClinical, canStartMastery, chartFindings, eligible, labResults, masteryTask } from "./clinical-engine.js";
import { singleChoiceForm } from "./milestone-ui.js";
import { append, button, element, multilineText, scene } from "./ui.js";
import { imageWorkstation } from "./workstation.js";

function focusHeading(label) {
  const heading = element("h2", "panel-title", label);
  heading.tabIndex = -1;
  heading.dataset.teachingFocus = "";
  return heading;
}

function questionFocus(node) {
  node.tabIndex = -1;
  node.dataset.questionFocus = "";
  return node;
}

function teachingButton(label, click, options = {}) {
  return button(label, click, { className: "game-button", ...options });
}

function mechanismDiagram(step) {
  const list = element("ol", "teaching-diagram order-workspace");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", "Mechanism diagram");
  step.diagram.forEach((label) => list.append(element("li", "", label)));
  return list;
}

function timeLine(ctx, entries) {
  const list = element("ol", "trail-stats teaching-timeline");
  for (const entry of entries) {
    const known = ctx.config.investigations.some((item) => item.findingIds?.includes(entry.findingId) &&
      ctx.progress.investigated.includes(item.id));
    const finding = ctx.config.findings.find(({ id }) => id === entry.findingId);
    append(list, append(element("li"),
      element("strong", "", entry.label),
      multilineText("p", "", known ? finding.text : "Open the matching history topic to record this clue.")));
  }
  return append(element("section", "paper teaching-evidence"), element("h3", "panel-title", "Medication timeline"), list);
}

export function evidenceCard(ctx, card, level = "h3") {
  const findings = new Map([...chartFindings(ctx.config, ctx.progress).values()].flat().map((item) => [item.id, item]));
  const labs = new Map(labResults(ctx.config, ctx.progress).map((row) => [row.id, row]));
  const cardNode = append(element("section", "paper teaching-evidence"), element(level, "panel-title", card.title),
    card.recap && multilineText("p", "", card.recap));
  const evidence = element("dl");
  for (const id of card.findingIds ?? []) {
    const finding = findings.get(id);
    if (finding) append(evidence, element("dt", "", finding.title), multilineText("dd", "", finding.text));
  }
  for (const id of card.testIds ?? []) {
    const row = labs.get(id);
    if (row?.result != null) append(evidence, element("dt", "", row.label), element("dd", "", [row.result, row.unit].join(" ").trim()));
  }
  const specimen = availableSpecimens(ctx.config, ctx.progress).find(({ id }) => id === card.specimenId);
  return append(cardNode, evidence.childElementCount && evidence, specimen && imageWorkstation(specimen, ctx.progress));
}

function teachingStep(ctx, step, feedback) {
  const { mentor, steps } = ctx.config.teachingSequence;
  const answers = ctx.progress.teaching.responses ?? {};
  const nextQuestion = step.questions?.find(({ id }) => !Object.hasOwn(answers, id));
  const index = steps.indexOf(step);
  const panel = append(element("div", "teaching-script"),
    element("p", "assessment-type", "Step " + (index + 1) + " of " + steps.length),
    step.evidence && evidenceCard(ctx, step.evidence),
    feedback && multilineText("p", "paper teaching-feedback", feedback));
  const responses = (step.questions ?? []).map((question) =>
    question.choices.find(({ id }) => id === answers[question.id])).filter(Boolean);
  // Keep feedback for the most recent attempt in view while there is another prompt.
  const reviewable = nextQuestion ? responses.slice(0, -1) : responses;
  if (nextQuestion && responses.length) {
    append(panel, questionFocus(multilineText("p", "paper teaching-feedback", responses.at(-1).feedback)));
  }
  if (reviewable.length && (nextQuestion || responses.length > 1)) {
    const history = element("ul", "note-list");
    for (const choice of reviewable) {
      append(history, append(element("li", "note"), element("strong", "", choice.label), multilineText("p", "note-text", choice.feedback)));
    }
    append(panel, append(element("details", "hint"), element("summary", "", "Review your responses"), history));
  } else if (!nextQuestion && responses.length === 1) {
    append(panel, questionFocus(multilineText("p", "paper teaching-feedback", responses[0].feedback)));
  }
  if (nextQuestion) {
    const form = singleChoiceForm(nextQuestion.choices, nextQuestion.prompt, "Submit response",
      (response) => ctx.action("teaching-answer", { id: nextQuestion.id, response }));
    if (!responses.length) questionFocus(form.querySelector("legend"));
    append(panel, form, nextQuestion.hint && append(element("details", "hint"),
      element("summary", "", "Show hint"), multilineText("p", "", nextQuestion.hint)));
  } else {
    const dialogue = scene(mentor, step.text);
    if (responses.length !== 1) questionFocus(dialogue.querySelector(".speech"));
    append(panel, dialogue, step.diagram && mechanismDiagram(step),
      teachingButton(index === steps.length - 1 ? "Review the evidence" : "Next step",
        () => ctx.action("teaching-next", { id: step.id }), { className: "game-button amber-button", primary: true }));
  }
  return panel;
}

function teachingFinish(ctx, evidence) {
  const sequence = ctx.config.teachingSequence;
  const { masteryStarted } = ctx.progress.teaching;
  const ready = canStartMastery(ctx.config, ctx.progress);
  return append(element("section"), questionFocus(focusHeading("Put the clues together")),
    scene(sequence.mentor, sequence.synthesis.text), evidence,
    append(element("div", "teaching-controls"),
      teachingButton("Review the walkthrough", () => ctx.action("teaching-review")),
      teachingButton("Open field notebook", ctx.openChart, { icon: "notebook", focusKey: "open-chart" }),
      !ready && teachingButton("Return to dialogue", () => ctx.action("tab", { id: "dialogue" })),
      !ready && teachingButton("Review lab evidence", () => ctx.action("tab", { id: "laboratory" })),
      teachingButton(masteryStarted ? "Return to Mastery Check" : "Start Mastery Check",
        () => ctx.action(masteryStarted ? "tab" : "start-mastery", masteryStarted ? { id: "mastery" } : {}),
        { disabled: !ready, className: "game-button amber-button", primary: true })),
    !ready && multilineText("p", "muted-copy", sequence.mastery.preparation ?? "Record the prerequisite clues before starting the Mastery Check."));
}

// Let students commit a working differential before seeing the mentor's first clue.
function handoffPanel(ctx, observation) {
  const { config, episode, progress } = ctx;
  const sequence = config.teachingSequence;
  const panel = element("section", "handoff");
  const title = element("h3", "panel-title", "Your one-sentence handoff");
  title.id = "handoff-heading";
  title.tabIndex = -1;
  panel.setAttribute("aria-labelledby", title.id);
  const prompt = element("p", "handoff-prompt", sequence.handoffPrompt);
  prompt.id = "handoff-prompt";
  const guide = element("p", "handoff-guide", episode.week <= 2
    ? "Give your leading diagnosis, the finding that supports it most, and what would change your mind."
    : episode.week <= 4 ? "Leading diagnosis · Strongest clue · What would change your mind?" : "Working diagnosis · Evidence · Uncertainty");
  guide.id = "handoff-guide";
  const input = element("textarea");
  input.rows = 3;
  input.maxLength = CHART_LIMIT;
  input.value = progress.differential;
  input.dataset.chartField = "differential";
  input.setAttribute("aria-describedby", "handoff-prompt handoff-guide handoff-note");
  input.addEventListener("input", () => ctx.action("edit-chart", { field: "differential", value: input.value }));
  const note = element("p", "muted-copy", "Typing updates your local notebook. Save a copy for the debrief or skip and keep your notes. Use fictional details only.");
  note.id = "handoff-note";
  const start = handoff => observation
    ? ctx.action("observe-smear", { id: observation.id, handoff })
    : ctx.action("start-teaching", { handoff });
  const save = teachingButton("Save & start walkthrough", () => start("save"), {
    className: "game-button amber-button", disabled: !input.value.trim(), focusKey: "save-handoff",
  });
  return append(panel,
    element("p", "assessment-type", "Clinical reasoning · Optional · No XP"),
    title,
    observation && element("p", "handoff-observation", "Your observation · " + observation.label),
    prompt, guide,
    episode.week === 1 && element("p", "handoff-model",
      "Example from another case · “I suspect a foodborne illness because three diners got sick after the same meal, but I’d reconsider if symptoms began before dinner.”"),
    append(element("label", "chart-field"),
      element("span", "", "Field notebook · Differential diagnoses"), input),
    note,
    append(element("div", "teaching-controls"), save,
      teachingButton("Skip & start walkthrough", () => start("skip"), { focusKey: "skip-handoff" }),
      teachingButton("Review notebook", ctx.openChart, { className: "chart-link", focusKey: "handoff-chart" })));
}

export function chartTeaching(ctx) {
  const { activity, steps } = ctx.config.teachingSequence;
  const { activityStarted, stepId } = ctx.progress.teaching;
  const panel = append(element("div", "paper clinical-workspace"), focusHeading(activity.title));
  if (!activityStarted) {
    const ready = eligible(activity, ctx.progress);
    if (ready && ctx.config.teachingSequence.handoffPrompt) return append(panel, handoffPanel(ctx));
    return append(panel, element("p", "muted-copy", ready ? "Your evidence is ready. This activity carries no XP." : activity.preparation),
      teachingButton("Start teaching activity", () => ctx.action("start-teaching"),
        { disabled: !ready, className: "game-button amber-button", primary: true }));
  }
  const step = steps.find(({ id }) => id === stepId);
  // A focused specimen or result takes the workspace for this step. The paired cards return for synthesis.
  const cards = !step?.evidence && activity.cards?.length
    ? append(element("div", "teaching-layout"), ...activity.cards.map((card) => evidenceCard(ctx, card)))
    : null;
  if (!step) return append(panel, teachingFinish(ctx, cards));
  return append(panel, cards, teachingStep(ctx, step));
}

export function guidedSpecimen(ctx, specimen) {
  const sequence = ctx.config.teachingSequence;
  const { observation } = sequence;
  const { answer, stepId } = ctx.progress.teaching;
  const released = answer ? observation.highlight : undefined;
  const cleanSpecimen = answer ? specimen : { ...specimen, annotations: [] };
  const image = append(element("div"),
    imageWorkstation({ ...cleanSpecimen, alt: observation.visualDescription }, ctx.progress, [], undefined, released),
    released && multilineText("p", "muted-copy teaching-highlight-description", released.description));

  if (!answer) {
    const pending = observation.choices.find(choice => choice.id === ctx.progress.teaching.pendingObservation);
    if (pending) return append(element("section", "guided-specimen"), focusHeading("Observe the smear"),
      append(element("div", "teaching-layout handoff-smear"), handoffPanel(ctx, pending), image));
    return append(element("section", "guided-specimen"), focusHeading("Observe the smear"), image,
      element("p", "muted-copy", "This observation carries no XP."),
      singleChoiceForm(observation.choices, observation.prompt, "Submit observation",
        (id) => ctx.action(sequence.handoffPrompt ? "stage-observation" : "observe-smear", { id })));
  }

  const stepIndex = sequence.steps.findIndex(({ id }) => id === stepId);
  const step = sequence.steps[stepIndex];
  if (step) {
    const choice = observation.choices.find(({ id }) => id === answer);
    return append(element("section", "guided-specimen"), focusHeading(displaySpeaker(sequence.mentor.speaker) + "’s walkthrough"),
      append(element("div", "teaching-layout"), image, teachingStep(ctx, step, stepIndex === 0 && choice.feedback)));
  }

  return teachingFinish(ctx, append(element("div", "teaching-layout"), timeLine(ctx, sequence.synthesis.timeline), image));
}

export function masteryWorkspace(ctx) {
  const { config, progress } = ctx;
  const { mastery: { order }, mentor } = config.teachingSequence;
  const task = masteryTask(config, progress);
  const panel = append(element("div", "paper clinical-workspace"), focusHeading("Mastery Check"));
  if (!task || !availableTask(config, progress, task)) {
    return append(panel, element("p", "muted-copy", "Review the prerequisite clues to continue the Mastery Check."));
  }
  const index = order.indexOf(task.id);
  const feedback = progress.review[task.id];
  const assessment = assessmentForm(task, progress, (response) => ctx.action("submit", { id: task.id, response }),
    { diagnosis: task.id === config.diagnosis.id, mentor });
  questionFocus(assessment.node.querySelector("h3"));
  const specimen = task.type === "image" && availableSpecimens(config, progress).find(({ id }) => id === task.specimenId);
  const hotspots = specimen && task.interaction === "hotspot" && !feedback?.correct
    ? (specimen.hotspots ?? []).filter((marker) => eligible(marker, progress) && task.options.some(({ id }) => id === marker.id)) : [];
  append(panel, element("p", "assessment-type", "Question " + (index + 1) + " of " + order.length),
    specimen && imageWorkstation(specimen, progress, hotspots, assessment), assessment.node);
  if (feedback?.correct) {
    const unlocked = item => item.requires?.includes("pass:" + task.id) && eligible(item, progress);
    for (const teachingImage of availableSpecimens(config, progress).filter(unlocked)) {
      panel.append(append(element("details", "hint released-image"),
        element("summary", "", "Review image · " + teachingImage.title),
        imageWorkstation(teachingImage, progress)));
    }
    const released = config.tests.filter(unlocked);
    if (released.length) {
      const rows = labResults(config, progress).filter(row => released.some(test => test.id === row.id));
      if (rows.length) {
        const notice = element("div", "released-results");
        for (const row of rows) notice.append(element("p", "", row.label + " · " + [row.result, row.unit].join(" ").trim()));
        panel.append(append(notice, button("View new results in Lab", () => ctx.jumpTo("laboratory", null, rows[0].id),
          { className: "chart-link" })));
      }
    }
    for (const item of config.investigations.filter(unlocked)) {
      if (item.specimenIds?.length && !progress.investigated.includes(item.id)) {
        panel.append(button("New image request · " + item.label, () => ctx.jumpTo("specimens", "investigate-" + item.id),
          { className: "chart-link" }));
      }
    }
  }
  if (index < order.length - 1 && (feedback?.correct || task.optional)) {
    panel.append(teachingButton(feedback?.correct ? "Next question" : "Skip optional question",
      () => ctx.action("mastery-next", { id: task.id }), { className: "game-button amber-button", primary: feedback?.correct }));
  } else if (index === order.length - 1 && canCompleteClinical(config, progress)) {
    panel.append(teachingButton("Finish Mastery Check", () => ctx.action("complete"),
      { className: "game-button amber-button", primary: true }));
    if (ctx.openRanked) {
      panel.append(teachingButton("Open ranked assessment", ctx.openRanked, { focusKey: "ranked-assessment" }));
    }
  }
  return panel;
}
