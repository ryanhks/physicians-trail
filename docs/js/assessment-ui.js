import { isChoiceAssessment, normalizeResponse, remainingPracticeXp, taskFeedback } from "./clinical-engine.js";
import { CHALLENGE_TYPES } from "./clinical-schema.js";
import { append, button, distractorDetails, element, mentorHint, multilineText } from "./ui.js";

// Keep unsubmitted responses across workspace switches only. A replay gets fresh progress.
const drafts = new WeakMap();

export function assessmentForm(task, progress, submit, { diagnosis = false, commitKey = 9, mentor } = {}) {
  const review = progress.review[task.id];
  const area = element("section", "assessment");
  append(area,
    element("p", "assessment-type", diagnosis ? "Diagnostic commitment" : CHALLENGE_TYPES[task.type] + (task.optional ? " · Optional" : "")),
    element("h3", "panel-title", task.title),
    multilineText("p", "question", task.prompt),
  );

  const objectives = element("ul", "objectives");
  for (const objective of task.objectives) objectives.append(multilineText("li", "", objective));
  area.append(append(element("details", "hint objectives-panel"), element("summary", "", "Learning objectives"), objectives));
  if (review) {
    const outcome = element("div", "feedback assessment-feedback" + (review.correct ? " is-correct" : " is-incorrect"));
    const label = element("h4", "", review.correct ? "Mastered" : "Review and retry");
    label.tabIndex = -1;
    label.dataset.clinicalFeedback = "true";
    outcome.append(label);
    const feedback = taskFeedback(task, review);
    if (!review.correct) {
      outcome.append(multilineText("p", "", task.retryFeedback ?? "Review the evidence and submit another response."));
      for (const option of feedback.options) {
        outcome.append(append(multilineText("p"), element("strong", "", option.label + ". "), document.createTextNode(option.feedback)));
      }
    }
    if (feedback.explanation) outcome.append(multilineText("p", "", feedback.explanation));
    const score = progress.scores[task.id];
    if (review.correct) outcome.append(element("small", "xp-earned", "+" + score.xp + " XP credited"));
    else if (isChoiceAssessment(task)) {
      outcome.append(element("p", "chart-count", score?.mastered
        ? score.xp + " XP already credited for this question."
        : remainingPracticeXp(task, score) + " of " + task.xp + " XP still available."));
    }
    area.append(outcome);
    if (review.correct && isChoiceAssessment(task)) {
      append(area, distractorDetails(task.options, task.correct));
    }
  }
  if (review?.correct) return { node: area, choose: () => {} };

  const multiple = task.type === "multi" || task.type === "sequence";
  const matching = task.type === "matching";
  const draft = drafts.get(progress);
  let response = draft?.id === task.id ? draft.response : review ? structuredClone(review.response)
    : multiple ? [] : matching ? {} : null;
  const controls = element("div", "assessment-options");
  const buttons = new Map();
  const order = task.type === "sequence" ? element("ol", "response-order") : null;
  const selection = element("p", "response-status");
  selection.setAttribute("role", "status");
  const commit = button(diagnosis ? "Commit diagnosis" : "Submit response", () => {
    const answer = normalizeResponse(task, response);
    if (answer !== null) {
      drafts.delete(progress);
      submit(answer);
    }
  }, { className: "game-button amber-button", shortcut: commitKey, primary: !diagnosis, focusKey: "commit-" + task.id });

  // Each open specimen view mirrors the form's single source of truth.
  const observers = new Set();
  function observeSelection(listener) {
    observers.add(listener);
    listener(response);
    return () => observers.delete(listener);
  }

  function update() {
    drafts.set(progress, { id: task.id, response });
    for (const listener of observers) listener(response);
    for (const [id, control] of buttons) {
      const selected = multiple ? response.includes(id) : response === id;
      control.setAttribute("aria-pressed", String(selected));
    }
    if (order) {
      order.replaceChildren(...response.map((id) => element("li", "", task.options.find((option) => option.id === id).label)));
      selection.textContent = response.length + " of " + task.options.length + " steps placed.";
    }
    commit.disabled = normalizeResponse(task, response) === null;
  }

  function choose(id) {
    if (!buttons.has(id)) return;
    if (multiple) response = response.includes(id) ? response.filter((value) => value !== id) : [...response, id];
    else response = id;
    update();
  }
  if (matching) {
    for (const item of task.items) {
      const select = element("select", "match-select");
      const empty = element("option", "", "Choose a match");
      empty.value = "";
      select.append(empty);
      for (const option of task.options) {
        const choice = element("option", "", option.label);
        choice.value = option.id;
        select.append(choice);
      }
      select.value = response[item.id] ?? "";
      select.addEventListener("change", () => {
        if (select.value) response[item.id] = select.value;
        else delete response[item.id];
        update();
      });
      append(controls, append(element("label", "match-row"), element("span", "", item.label), select));
    }
  } else {
    task.options.forEach((option, index) => {
      const control = button(option.label, () => choose(option.id), {
        className: "choice-button assessment-choice", shortcut: index + 1, focusKey: "option-" + option.id,
      });
      buttons.set(option.id, control);
      controls.append(control);
    });
  }

  append(area,
    order && element("p", "muted-copy", "Choose steps in order. Select a placed step again to remove it."),
    task.type === "multi" && element("p", "muted-copy", "Select all that apply."), controls);
  if (order) {
    append(area, append(element("div", "order-workspace"),
      selection, order,
      button("Clear order", () => { response = []; update(); }, { className: "game-button" }),
    ));
  }

  append(area, append(element("div", "assessment-actions"), commit));
  if (task.hint) area.append(mentorHint(task.hint, mentor));
  update();
  return { node: area, choose, observeSelection };
}
