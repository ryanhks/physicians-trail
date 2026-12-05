import { assessmentForm } from "./assessment-ui.js";
import { availableSpecimens, availableTask, canCompleteClinical, canStartMastery, eligible, masteryTask } from "./clinical-engine.js";
import { singleChoiceForm } from "./milestone-ui.js";
import { append, button, element, multilineText, scene } from "./ui.js";
import { imageWorkstation } from "./workstation.js";

function focusHeading(label) {
  const heading = element("h2", "panel-title", label);
  heading.tabIndex = -1;
  heading.dataset.teachingFocus = "";
  return heading;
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

export function guidedSpecimen(ctx, specimen) {
  const sequence = ctx.config.teachingSequence;
  const { observation } = sequence;
  const { answer, stepId, masteryStarted } = ctx.progress.teaching;
  const released = answer ? observation.highlight : undefined;
  const cleanSpecimen = answer ? specimen : { ...specimen, annotations: [] };
  const image = append(element("div"),
    imageWorkstation(cleanSpecimen, ctx.progress, [], undefined, released),
    append(element("details", "hint"), element("summary", "", "Read the image description"),
      multilineText("p", "", observation.visualDescription)),
    released && multilineText("p", "muted-copy teaching-highlight-description", released.description));

  if (!answer) {
    return append(element("section", "guided-specimen"), focusHeading("Observe the smear"), image,
      singleChoiceForm(observation.choices, observation.prompt, "Submit observation",
        (id) => ctx.action("observe-smear", { id })));
  }

  const stepIndex = sequence.steps.findIndex(({ id }) => id === stepId);
  const step = sequence.steps[stepIndex];
  if (step) {
    const choice = observation.choices.find(({ id }) => id === answer);
    return append(element("section", "guided-specimen"), focusHeading("Dr. Horio’s walkthrough"),
      append(element("div", "teaching-layout"), image,
        append(element("div", "teaching-script"),
          stepIndex === 0 && multilineText("p", "paper teaching-evidence", choice.feedback),
          element("p", "assessment-type", "Step " + (stepIndex + 1) + " of " + sequence.steps.length),
          scene(sequence.mentor, step.text),
          mechanismDiagram(step),
          teachingButton(stepIndex === sequence.steps.length - 1 ? "Compare the clues" : "Next step",
            () => ctx.action("teaching-next", { id: step.id }),
            { className: "game-button amber-button", primary: true }))));
  }

  const ready = canStartMastery(ctx.config, ctx.progress);
  return append(element("section", "guided-specimen"), focusHeading("Put the clues together"),
    scene(sequence.mentor, sequence.synthesis.text),
    append(element("div", "teaching-layout"), timeLine(ctx, sequence.synthesis.timeline), image),
    append(element("div", "teaching-controls"),
      teachingButton("Review the mechanism", () => ctx.action("teaching-review")),
      teachingButton("Open field notebook", ctx.openChart, { icon: "notebook", focusKey: "open-chart" }),
      !ready && teachingButton("Return to dialogue", () => ctx.action("tab", { id: "dialogue" })),
      !ready && teachingButton("Review lab evidence", () => ctx.action("tab", { id: "laboratory" })),
      teachingButton(masteryStarted ? "Return to Mastery Check" : "Start Mastery Check",
        () => ctx.action(masteryStarted ? "tab" : "start-mastery", masteryStarted ? { id: "mastery" } : {}),
        { disabled: !ready, className: "game-button amber-button", primary: true })),
    !ready && multilineText("p", "muted-copy", sequence.mastery.preparation ?? "Record the prerequisite clues before starting the Mastery Check."));
}

export function masteryWorkspace(ctx) {
  const { config, progress } = ctx;
  const order = config.teachingSequence.mastery.order;
  const task = masteryTask(config, progress);
  const panel = append(element("div", "paper clinical-workspace"), focusHeading("Mastery Check"));
  if (!task || !availableTask(config, progress, task)) {
    return append(panel, element("p", "muted-copy", "Review the prerequisite clues to continue the Mastery Check."));
  }
  const index = order.indexOf(task.id);
  const feedback = progress.review[task.id];
  const assessment = assessmentForm(task, progress, (response) => ctx.action("submit", { id: task.id, response }),
    { diagnosis: task.id === config.diagnosis.id });
  const specimen = task.type === "image" && availableSpecimens(config, progress).find(({ id }) => id === task.specimenId);
  const hotspots = specimen && task.interaction === "hotspot" && !feedback?.correct
    ? (specimen.hotspots ?? []).filter((marker) => eligible(marker, progress) && task.options.some(({ id }) => id === marker.id)) : [];
  append(panel, element("p", "assessment-type", "Question " + (index + 1) + " of " + order.length),
    specimen && imageWorkstation(specimen, progress, hotspots, assessment.choose), assessment.node);
  if (index < order.length - 1 && (feedback?.correct || task.optional)) {
    panel.append(teachingButton(feedback?.correct ? "Next question" : "Skip optional question",
      () => ctx.action("mastery-next", { id: task.id }), { className: "game-button amber-button", primary: feedback?.correct }));
  } else if (index === order.length - 1 && canCompleteClinical(config, progress)) {
    panel.append(teachingButton("Finish Mastery Check", () => ctx.action("complete"),
      { className: "game-button amber-button", primary: true }));
  }
  return panel;
}
