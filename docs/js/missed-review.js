import { assessmentForm } from "./assessment-ui.js";
import {
  assessments, availableSpecimens, chartFindings, createClinicalProgress, eligible, gradeAssessment,
  investigationPlan, labResults, normalizeResponse,
} from "./clinical-engine.js";
import { labTables } from "./lab-results.js";
import { evidenceCard } from "./teaching-ui.js";
import { append, button, element, multilineText } from "./ui.js";
import { imageWorkstation } from "./workstation.js";

// Walkthrough and Final Challenge responses use the same unscored form as Mastery.
function asSingle(question, title) {
  return {
    id: question.id ?? "observation", type: "single", title,
    prompt: question.prompt, correct: question.correct, hint: question.hint,
    explanation: question.explanation ?? question.choices.find(o => o.id === question.correct).feedback,
    options: question.choices.map(o => ({ ...o, feedback: o.feedback ?? o.distractorExplanation })),
  };
}

export function missedQuestions(engine, weekId) {
  const items = [];
  for (const episode of engine.bundle.episodes) {
    if ((weekId && episode.id !== weekId) || !engine.canOpenEpisode(episode.id)) continue;
    for (const [index, encounter] of episode.encounters.entries()) {
      const config = encounter.clinical;
      const sequence = config?.teachingSequence;
      if (config?.mode !== "clinical" || !sequence) continue;
      const saved = engine.clinicalProgress(episode, encounter);
      if (!saved.completedEver) continue;

      // Use a clean chart. Exclude personal notes, mentor annotations and late
      // reports. A replay may have cleared the original investigation list.
      const evidence = createClinicalProgress(config);
      const required = investigationPlan(config, evidence).core.map(entry => entry.item.id);
      evidence.investigated = [...new Set([...required, ...saved.investigated])];
      const patient = "Week " + episode.week + (index === 0 ? "A" : "B");
      const add = (kind, task, cards = []) => {
        items.push({ patient, kind, task, encounter, evidence, cards });
      };
      const tasks = assessments(config);
      for (const id of sequence.mastery.order) {
        const score = saved.scores[id];
        if (score?.attempts > 1 && score.mastered && score.firstCorrect === false) {
          add("Mastery", tasks.find(task => task.id === id));
        }
      }
      const final = config.finalChallenge;
      if (final && saved.finalChallenge?.id === final.id && saved.finalChallenge.correct === false) {
        add("Final Challenge", asSingle(final, "Apply the evidence"));
      }
      if (!saved.teaching.walkthroughComplete) continue;
      const { observation, activity } = sequence;
      if (observation && saved.teaching.answer && saved.teaching.answer !== observation.correct) {
        add("Walkthrough", { ...asSingle(observation, "Observe the smear"), specimenId: observation.specimenId });
      }
      for (const step of sequence.steps) {
        for (const q of step.questions ?? []) {
          const response = saved.teaching.responses?.[q.id];
          if (response && response !== q.correct) {
            add("Walkthrough", asSingle(q, activity?.title ?? "Follow the mechanism"),
              step.evidence ? [step.evidence] : activity?.cards);
          }
        }
      }
    }
  }
  return items;
}

// No GameEngine reference or dispatch path. Each entry owns its draft and retries.
export function reviewSession(items) {
  const attempts = items.map(() => ({ review: {}, scores: {} }));
  function result(index) {
    return attempts[index].review[items[index].task.id];
  }
  function submit(index, answer) {
    const { task } = items[index];
    const response = normalizeResponse(task, answer);
    if (response === null || result(index)?.correct) return false;
    attempts[index].review[task.id] = { response, correct: gradeAssessment(task, response) };
    return true;
  }
  return { attempts, result, submit };
}

function chart(item) {
  const { encounter, evidence } = item;
  const config = encounter.clinical;
  const details = append(element("details", "review-chart"), element("summary", "", "Case evidence"),
    multilineText("p", "", encounter.vignette));
  for (const findings of chartFindings(config, evidence).values()) {
    for (const finding of findings) {
      append(details, element("strong", "", finding.title), multilineText("p", "", finding.text));
    }
  }
  const rows = labResults(config, evidence);
  if (rows.length) details.append(labTables(rows, { encounter, config, progress: evidence }, "review"));
  return details;
}

export function missedReview(items) {
  const session = reviewSession(items);
  const root = element("section", "missed-review");
  const title = element("h2", "panel-title", "Missed questions");
  title.id = "dialog-title";
  const status = element("p", "review-status");
  status.setAttribute("role", "status");
  const jump = element("select", "match-select");
  jump.setAttribute("aria-label", "Choose a missed question");
  const content = element("div", "review-content");
  const actions = element("div", "teaching-controls");
  append(root, title, element("p", "muted-copy", "Practice only. Your scores and original answers stay unchanged. Closing ends this review."),
    status, jump, content, actions);

  function render(index, submitted = false) {
    const item = items[index];
    const { patient, kind, encounter, task, evidence, cards } = item;
    const config = encounter.clinical;
    const result = session.result(index);
    const count = items.filter((_, i) => session.result(i)?.correct).length;
    status.textContent = "Question " + (index + 1) + " of " + items.length + " · " + count + " correct this session";
    jump.replaceChildren(...items.map((entry, i) => element("option", "",
      (session.result(i)?.correct ? "✓ " : "") + (i + 1) + " · " + entry.patient + " · " + entry.kind + " · " + entry.task.title)));
    jump.selectedIndex = index;

    // Use only the original unmarked evidence until the learner answers.
    const heading = element("h3", "panel-title", patient + " · " + encounter.title);
    heading.tabIndex = -1;
    const form = assessmentForm(task, session.attempts[index], response => {
      if (session.submit(index, response)) render(index, true);
    }, { practice: true, mentor: config.teachingSequence.mentor, diagnosis: task.id === config.diagnosis.id });
    content.replaceChildren(heading, chart(item));
    for (const card of cards) content.append(evidenceCard({ config, progress: evidence }, card));
    const specimen = availableSpecimens(config, evidence).find(s => s.id === task.specimenId);
    if (specimen) {
      const hotspots = task.interaction === "hotspot" && !result?.correct
        ? (specimen.hotspots ?? []).filter(marker => eligible(marker, evidence) && task.options.some(o => o.id === marker.id))
        : [];
      content.append(imageWorkstation(specimen, evidence, hotspots, form));
    }
    content.append(form.node);
    actions.replaceChildren();
    if (index > 0) actions.append(button("Previous", () => render(index - 1)));
    if (index + 1 < items.length) {
      actions.append(button("Next question", () => render(index + 1), {
        className: "game-button amber-button", primary: Boolean(result?.correct), focusKey: "review-next",
      }));
    } else if (count < items.length && items.some((_, i) => i !== index && !session.result(i)?.correct)) {
      actions.append(button("Return to unfinished questions", () =>
        render(items.findIndex((_, i) => i !== index && !session.result(i)?.correct)), { primary: Boolean(result?.correct) }));
    }
    if (count === items.length) actions.append(element("strong", "review-complete", "All questions correct this session."));
    if (root.isConnected) {
      const target = submitted ? content.querySelector("[data-clinical-feedback]") : heading;
      target.focus({ preventScroll: true });
      if (submitted) target.scrollIntoView({ block: "start" });
      else root.scrollTop = 0;
    }
  }
  jump.addEventListener("change", () => render(jump.selectedIndex));
  render(0);
  return root;
}
