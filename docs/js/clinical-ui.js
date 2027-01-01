import { artImage } from "./art.js";
import { assessmentForm } from "./assessment-ui.js";
import {
  availableSpecimens, availableTask, canCompleteClinical, chartFindings,
  CHART_LIMIT, CLINICAL_TABS, eligible, investigationPlan, labResults, unlockedTopic,
} from "./clinical-engine.js";
import { CHALLENGE_TYPES, CODEX_SECTIONS, INVESTIGATION_CATEGORIES } from "./clinical-schema.js";
import { labTables } from "./lab-results.js";
import { append, button, element, heading, multilineText, scene } from "./ui.js";
import { chartTeaching, guidedSpecimen, masteryWorkspace } from "./teaching-ui.js";
import { codexFigure, imageWorkstation } from "./workstation.js";

function panelHeading(title) {
  const name = element("h2", "panel-title", title);
  name.tabIndex = -1;
  name.dataset.clinicalPanelHeading = "true";
  return name;
}

const examHeadings = new Set([
  "general", "general appearance", "constitutional", "vital signs",
  "heent", "head", "head and neck", "eye", "eyes", "ear", "ears", "nose", "throat", "neck",
  "cardiovascular", "cardiac", "heart", "cv", "pulmonary", "respiratory", "lung", "lungs", "chest",
  "abdomen", "abdominal", "gi", "genitourinary", "extremities", "musculoskeletal", "skin",
  "neurologic", "neurological", "neuro", "mental status", "lymphatic", "lymph nodes",
]);

export function examinationSections(text) {
  const sections = [];
  for (const line of text.split("\n")) {
    const colon = line.indexOf(":");
    if (colon > 0 && examHeadings.has(line.slice(0, colon).trim().toLowerCase())) {
      sections.push({ heading: line.slice(0, colon + 1), text: line.slice(colon + 1) });
    } else if (sections.length) {
      sections.at(-1).text += "\n" + line;
    } else {
      sections.push({ heading: "", text: line });
    }
  }
  return sections;
}

function findingText(finding, category) {
  const sections = category === "exam" ? examinationSections(finding.text) : [];
  if (!sections.some(({ heading }) => heading)) return multilineText("p", "note-text", finding.text);
  const block = element("div", "exam-findings");
  for (const [index, { heading, text }] of sections.entries()) {
    const system = multilineText("p", "exam-system");
    if (heading) system.append(element("strong", "", heading));
    system.append(document.createTextNode(text));
    if (index > 0) block.append("\n");
    block.append(system);
  }
  return block;
}

function investigationCard(ctx, item, index) {
  const completed = ctx.progress.investigated.includes(item.id);
  const locked = !eligible(item, ctx.progress);
  const row = element("div", "investigation-card");
  const control = button(item.label, () => ctx.action("investigate", { id: item.id }), {
    className: "choice-button" + (completed ? " is-logged" : ""),
    disabled: completed || locked, shortcut: index < 8 ? index + 1 : undefined, focusKey: "investigate-" + item.id,
  });
  if (completed || locked) control.append(element("span", "choice-state", completed ? "Recorded" : "Locked"));
  append(row, element("p", "investigation-category", INVESTIGATION_CATEGORIES[item.category]), control);

  if (completed) {
    const result = element("div", "investigation-result");
    result.tabIndex = -1;
    result.dataset.investigationResult = item.id;
    for (const id of item.findingIds ?? []) {
      const finding = ctx.config.findings.find((entry) => entry.id === id);
      if (item.category === "exam") result.append(element("p", "note-title", finding.title));
      result.append(findingText(finding, item.category));
    }
    if (item.testIds?.length) {
      const count = item.testIds.length;
      result.append(button("View " + count + (count === 1 ? " result" : " results"),
        () => ctx.jumpTo("laboratory", null, item.testIds[0]), { className: "chart-link" }));
    }
    if (item.specimenIds?.length) result.append(element("p", "", "See the released images in Specimens and the field notebook."));
    row.append(result);
  }
  return row;
}

function investigations(ctx, filter) {
  const group = element("div", "investigation-list");
  ctx.config.investigations.filter(filter).forEach((item, index) => group.append(investigationCard(ctx, item, index)));
  return group;
}

function collapsible(title, body, key, chartSections, defaultOpen = true) {
  const detail = append(element("details", "chart-section"), element("summary", "", title), body);
  detail.open = chartSections.get(key) ?? defaultOpen;
  detail.addEventListener("toggle", () => { chartSections.set(key, detail.open); });
  return detail;
}

export function clinicalChart(ctx, { full = false, titleTag = "h2", editable = true } = {}) {
  const chart = element("section", full ? "clinical-chart" : "paper clinical-chart");
  const title = element(titleTag, "panel-title", "Field notebook");
  title.id = titleTag === "h2" ? "clinical-notebook-heading" : "dialog-title";
  chart.setAttribute("aria-labelledby", title.id);
  append(chart, append(element("div", "notebook-heading"), title));
  const findings = chartFindings(ctx.config, ctx.progress);
  const tests = labResults(ctx.config, ctx.progress);
  const specimens = availableSpecimens(ctx.config, ctx.progress);
  const key = ctx.episode.id + ":" + ctx.encounter.id + ":";
  const body = element("div", "clinical-chart-body");
  if (full && ctx.encounter.patientCaption) {
    body.append(collapsible("Case introduction", multilineText("p", "", ctx.encounter.vignette),
      key + "vignette", ctx.chartSections, false));
  }
  if (!findings.size && !tests.length && !specimens.length) append(body, element("p", "muted-copy", "Investigation results will appear here."));

  for (const [category, list] of findings) {
    const entries = element("ul", "note-list");
    for (const finding of list) {
      entries.append(append(element("li", "note"), element("p", "note-title", finding.title), findingText(finding, category)));
    }
    body.append(collapsible(INVESTIGATION_CATEGORIES[category], entries, key + category, ctx.chartSections));
  }
  if (tests.length && full) {
    const labs = collapsible("Laboratory results", labTables(tests, ctx, "notebook"), key + "lab-results", ctx.chartSections);
    body.append(labs);
    title.parentElement.append(button("Jump to labs", () => {
      labs.open = true;
      labs.querySelector("summary").focus({ preventScroll: true });
      labs.scrollIntoView({ block: "start" });
    }, { className: "chart-link", focusKey: "notebook-labs" }));
  }
  if (tests.length && !full) body.append(element("p", "chart-count", tests.length + " recorded lab tests"));
  if (specimens.length) {
    const links = element("ul", "note-list");
    for (const specimen of specimens) {
      const node = ctx.openSpecimen
        ? button(specimen.title, () => ctx.openSpecimen(specimen.id), { className: "chart-link" })
        : element("span", "", specimen.title);
      links.append(append(element("li"), node));
    }
    body.append(collapsible("Specimen references", links, key + "images", ctx.chartSections));
  }

  if (full) {
    const learner = element("div", "chart-fields");
    append(learner, element("p", "muted-copy", "Stored in this browser. Use fictional details and avoid identifiers."));
    for (const [field, label] of [["differential", "Differential diagnoses"], ["notes", "Personal notes (optional)"]]) {
      const textarea = element("textarea");
      textarea.rows = 3;
      textarea.dataset.chartField = field;
      textarea.maxLength = CHART_LIMIT;
      textarea.value = ctx.progress[field];
      textarea.disabled = !editable;
      if (editable) textarea.addEventListener("input", () => ctx.action("edit-chart", { field, value: textarea.value }));
      learner.append(append(element("label", "chart-field"), element("span", "", label), textarea));
    }
    body.append(collapsible("Your notes", learner, key + "notes", ctx.chartSections));
  }
  chart.append(body);
  return chart;
}

function dialogueWorkspace(ctx) {
  const { config, progress, encounter } = ctx;
  const node = config.dialogue.nodes.find((item) => item.id === progress.node);
  const choices = element("div", "paper dialogue-choices");
  append(choices, panelHeading("Conversation"));
  const list = element("ul", "choice-list");
  const canReturnFromChoice = node.choices.some((choice) =>
    choice.to === config.dialogue.start && unlockedTopic(config, progress, choice));
  if (node.choices.length) {
    node.choices.forEach((choice, index) => {
      const visited = progress.choices.includes(choice.id);
      const locked = !unlockedTopic(config, progress, choice);
      const topic = button(choice.label, () => ctx.action("dialogue-choice", { id: choice.id }), {
        className: "choice-button", shortcut: index + 1, disabled: locked, focusKey: "topic-" + choice.id,
        primary: node.choices.length === 1 && canReturnFromChoice,
      });
      if (visited || locked) topic.append(element("span", "choice-state", visited ? "Visited" : "Locked"));
      list.append(append(element("li"), topic));
    });
  }
  if (node.id !== config.dialogue.start && !canReturnFromChoice) {
    list.append(append(element("li"), button("Back to topics", () => ctx.action("dialogue-topics"), {
      className: "choice-button", shortcut: node.choices.length + 1, primary: !node.choices.length,
    })));
  }
  const copy = config.investigations.some((item) => item.dialogueOnly)
    ? "Patient answers go directly into your field notebook."
    : "You can switch to another workspace at any time.";
  append(choices, list, element("p", "muted-copy", copy));
  const presentation = {
    ...encounter.scene,
    art: node.art ?? encounter.scene?.art,
    location: node.location ?? encounter.scene?.location,
    speaker: node.speaker,
    portrait: node.portrait ?? encounter.scene?.portrait,
  };
  const key = ctx.episode.id + ":" + encounter.id + ":" + node.id;
  const animate = ctx.settings.typewriter === true && !ctx.spoken.has(key);
  if (animate) ctx.spoken.add(key);
  return append(element("div", "clinical-dialogue-layout"), scene(presentation, node.text, { animate, focusable: true }), choices);
}

function specimenWorkspace(ctx) {
  const panel = append(element("div", "paper clinical-workspace"), panelHeading("Specimen workstation"));
  const specimens = availableSpecimens(ctx.config, ctx.progress);
  const actions = investigations(ctx, (item) => item.category === "imaging");
  if (!specimens.length) {
    return append(panel, element("p", "muted-copy", "Request available images to open them here."), actions);
  }

  const picker = element("div", "specimen-picker");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", "Available specimens");
  const specimen = specimens.find(({ id }) => id === ctx.progress.specimenId) ?? specimens[0];
  for (const item of specimens) {
    const control = button(item.title, () => ctx.action("specimen", { id: item.id }), {
      className: "game-button", focusKey: "specimen-" + item.id,
    });
    control.setAttribute("aria-pressed", String(item.id === specimen.id));
    picker.append(control);
  }
  const guided = ctx.config.teachingSequence;
  if (guided) {
    const requests = append(element("details", "hint"), element("summary", "", "Image requests"), actions);
    const ready = actions.querySelector("button:not(:disabled)");
    requests.open = Boolean(ready);
    return append(panel, ready && requests, specimens.length > 1 && picker,
      specimen.id === guided.observation?.specimenId ? guidedSpecimen(ctx, specimen) : imageWorkstation(specimen, ctx.progress),
      !ready && requests);
  }
  const imageTasks = ctx.config.challenges.filter((task) => task.specimenId === specimen.id && availableTask(ctx.config, ctx.progress, task));
  const imageTask = imageTasks.find(({ id }) => id === ctx.progress.challengeId) ??
    imageTasks.find(({ id }) => !ctx.progress.review[id]?.correct) ?? imageTasks[0];
  const assessment = imageTask ? assessmentForm(imageTask, ctx.progress,
    (response) => ctx.action("submit", { id: imageTask.id, response })) : null;
  const hotspots = imageTask?.interaction === "hotspot" && !ctx.progress.review[imageTask.id]?.correct
    ? (specimen.hotspots ?? []).filter((marker) => eligible(marker, ctx.progress) && imageTask.options.some(({ id }) => id === marker.id))
    : [];
  append(panel, picker, imageWorkstation(specimen, ctx.progress, hotspots, assessment));
  if (imageTasks.length > 1) {
    const questions = element("div", "specimen-picker");
    for (const task of imageTasks) {
      const control = button(task.title, () => ctx.action("challenge", { id: task.id }), {
        className: "game-button", focusKey: "image-task-" + task.id,
      });
      control.setAttribute("aria-pressed", String(task.id === imageTask.id));
      questions.append(control);
    }
    panel.append(questions);
  }
  return append(panel, assessment?.node, append(element("details", "hint"),
    element("summary", "", "Image requests"), actions));
}

function challengeWorkspace(ctx) {
  const panel = append(element("div", "paper clinical-workspace"), panelHeading("Educational challenges"));
  const menu = element("div", "challenge-menu");
  const available = ctx.config.challenges.filter((task) => availableTask(ctx.config, ctx.progress, task));
  const selected = ctx.config.challenges.find(({ id }) => id === ctx.progress.challengeId) ??
    available.find(({ id }) => !ctx.progress.review[id]?.correct) ?? available[0];
  for (const task of ctx.config.challenges) {
    const mastered = ctx.progress.review[task.id]?.correct;
    const status = mastered ? "Mastered" : available.includes(task) ? (task.optional ? "Optional" : "Ready") : "Locked";
    const tile = button(task.title, () => ctx.action("challenge", { id: task.id }), {
      className: "challenge-route", focusKey: "challenge-" + task.id,
    });
    tile.setAttribute("aria-pressed", String(selected?.id === task.id));
    tile.append(element("small", "", CHALLENGE_TYPES[task.type] + " · " + status));
    menu.append(tile);
  }
  panel.append(menu);
  if (!selected || !available.includes(selected)) return append(panel, element("p", "muted-copy", "This challenge opens when its prerequisite evidence is available."));
  if (selected.type === "image" && !ctx.progress.review[selected.id]?.correct) {
    return append(panel, button("Open image challenge", () => ctx.action("open-specimen", { id: selected.specimenId, challengeId: selected.id }), {
      className: "game-button amber-button",
    }));
  }
  return append(panel, assessmentForm(selected, ctx.progress, (response) =>
    ctx.action("submit", { id: selected.id, response })).node);
}

function workspace(ctx) {
  const panel = element("div", "paper clinical-workspace");
  switch (ctx.progress.tab) {
    case "teaching":
      return chartTeaching(ctx);
    case "mastery":
      return masteryWorkspace(ctx);
    case "investigation":
      return append(panel, panelHeading("Investigate the case"),
        element("p", "muted-copy", ctx.config.investigations.some((item) => item.dialogueOnly)
          ? "History is recorded in Dialogue. Review other available findings here."
          : "Choose observations in any available order. Findings are logged once."),
        investigations(ctx, (item) => item.category !== "labs" && item.category !== "imaging" && !item.dialogueOnly));
    case "laboratory": {
      const orders = ctx.config.investigations.filter(item => item.category === "labs");
      const count = orders.filter(item => ctx.progress.investigated.includes(item.id)).length;
      const results = labResults(ctx.config, ctx.progress);
      const requests = append(element("details", "lab-orders"),
        element("summary", "", "Lab requests · " + count + "/" + orders.length + " recorded"),
        investigations(ctx, item => item.category === "labs"));
      requests.open = !results.length || count < orders.length;
      const workup = ctx.config.caseQuestions?.find(item => item.type === "workup");
      return append(panel, panelHeading("Laboratory"),
        workup && count < orders.length && append(element("section", "case-discussion"),
          element("strong", "", "Before reviewing results · Optional"),
          multilineText("p", "", workup.prompt),
          element("p", "muted-copy", "Discuss the answer after the Final Challenge.")),
        requests,
        ctx.config.labNote && multilineText("p", "muted-copy", ctx.config.labNote),
        labTables(results, ctx, "workspace"));
    }
    case "specimens":
      return specimenWorkspace(ctx);
    case "diagnosis": {
      const task = ctx.config.diagnosis;
      panel.append(panelHeading("Diagnosis"));
      if (availableTask(ctx.config, ctx.progress, task)) {
        return append(panel, assessmentForm(task, ctx.progress, (response) => ctx.action("submit", { id: task.id, response }), { diagnosis: true }).node);
      }
      panel.append(element("p", "muted-copy", "Gather the prerequisite information before committing to a diagnosis."));
      if (ctx.episode.introScene) {
        const checklist = element("ul", "diagnosis-checklist");
        for (const requirement of task.requires ?? []) {
          if (!requirement.startsWith("investigation:")) continue;
          const id = requirement.slice("investigation:".length);
          const item = ctx.config.investigations.find((action) => action.id === id);
          const done = ctx.progress.investigated.includes(id);
          const source = item.dialogueOnly ? "Dialogue" : item.category === "labs" ? "Lab"
            : item.category === "imaging" ? "Specimens" : "Investigate";
          checklist.append(element("li", "", (done ? "Recorded" : "To do") + " · " + source + " · " + item.label));
        }
        if (checklist.childElementCount) panel.append(checklist);
      }
      return panel;
    }
    case "challenges":
      return challengeWorkspace(ctx);
    default:
      return dialogueWorkspace(ctx);
  }
}

function investigationChecklist(ctx) {
  const { config, progress } = ctx;
  const { core, extra, next, completed } = investigationPlan(config, progress);
  const section = element("section", "case-guide");
  section.setAttribute("aria-label", "Investigation checklist");
  const details = element("details", "case-checklist");
  const summary = element("summary");
  const meter = element("progress");
  meter.max = core.length;
  meter.value = completed;
  meter.setAttribute("aria-label", "Required investigations recorded");
  append(summary, element("span", "", "Investigations"), element("strong", "", completed + "/" + core.length), meter);
  details.append(summary);
  const list = (items) => {
    const group = element("ul", "case-tasks");
    for (const entry of items) {
      const { item, tab, done, ready, blocker } = entry;
      const row = element("li");
      const label = done ? "Recorded" : !ready ? "Locked" : CLINICAL_TABS[tab];
      const content = done || !ready ? element("div", "case-task") :
        button(item.label, () => jump(entry), { className: "case-task", focusKey: "check-" + item.id });
      if (done || !ready) content.append(element("span", "", item.label));
      content.prepend(element("span", "task-state", label));
      if (done) content.classList.add("task-done");
      if (blocker) content.append(element("small", "", "First · " + blocker));
      group.append(append(row, content));
    }
    return group;
  };

  function jump(entry) {
    details.open = false;
    ctx.jumpTo(entry.tab, entry.focusKey);
  }

  append(details, element("p", "", "Required for this case. Choose an open item to find it."), list(core));
  if (extra.length) details.append(append(element("details", "optional-tasks"),
    element("summary", "", "Optional investigations"), list(extra)));
  const teaching = progress.teaching;
  const tab = teaching.masteryStarted ? "mastery" : config.teachingSequence.activity ? "teaching" : "specimens";
  const destination = next ? "Next · " + CLINICAL_TABS[next.tab] :
    teaching.masteryStarted ? "Mastery Check" : teaching.walkthroughComplete ? "Review & start" :
      config.teachingSequence.activity || teaching.answer || teaching.pendingObservation ? "Walkthrough" : "View smear";
  const action = button(destination, () => jump(next ?? { tab }), { className: "case-next", focusKey: "next-investigation" });
  if (next) action.setAttribute("aria-label", destination + " · " + next.item.label);
  else if (progress.tab === tab) action.hidden = true;
  return append(section, details, action);
}

export function clinicalEncounter(ctx) {
  const page = element("section", "clinical-encounter");
  const training = ctx.config.mode === "training";
  const nav = element("nav", "clinical-nav");
  nav.setAttribute("aria-label", "Encounter workspaces");
  const guided = Boolean(ctx.config.teachingSequence);
  const tabs = Object.entries(CLINICAL_TABS).filter(([id]) => !guided || !["diagnosis", "challenges"].includes(id));
  if (ctx.config.teachingSequence?.activity) tabs.push(["teaching", ctx.config.teachingSequence.activity.title]);
  if (guided && ctx.progress.teaching.masteryStarted) tabs.push(["mastery", "Mastery Check"]);
  for (const [id, label] of tabs) {
    const control = button(label, () => ctx.action("tab", { id }), { className: "game-button", focusKey: "workspace-" + id });
    control.dataset.workspace = id;
    if (ctx.progress.tab === id) control.setAttribute("aria-current", "page");
    nav.append(control);
  }
  const actions = !guided && canCompleteClinical(ctx.config, ctx.progress) && append(element("div", "encounter-finish"),
    ctx.openRanked && button("Open ranked assessment", ctx.openRanked, {
      className: "game-button amber-button", focusKey: "ranked-assessment",
    }),
    button(ctx.openRanked ? "Finish in practice mode" : "Finish encounter", () => ctx.action("complete"), {
      className: ctx.openRanked ? "game-button" : "game-button amber-button", focusKey: "finish-encounter",
    }));
  const { title, patientCaption, vignette } = ctx.encounter;
  const header = append(element("div", "clinical-encounter-header"),
    heading(training ? "Fictional training encounter · Nonclinical" : null, title, patientCaption ?? vignette), nav);
  const primary = append(element("div", "clinical-primary"), workspace(ctx), actions);
  const notebook = append(element("aside", "clinical-sidebar"), clinicalChart(ctx));
  return append(page, header, guided && investigationChecklist(ctx), append(element("div", "clinical-layout"), primary, notebook));
}

export function codexPanel(entries, close) {
  const title = element("h2", "panel-title", "Medical codex");
  title.id = "dialog-title";
  const body = element("div", "codex-body");
  if (!entries.length) {
    body.append(element("p", "muted-copy", "Complete an encounter to unlock its reference entry."));
  }
  entries.forEach(({ config }, index) => {
    const { codex } = config;
    const details = element("details", "codex-entry");
    details.open = index === 0;
    append(details, multilineText("summary", "", codex.title), artImage(codex.illustration, { className: "codex-art" }));
    for (const [key, label] of Object.entries(CODEX_SECTIONS)) {
      append(details, element("h3", "", label), multilineText("p", "", codex[key]));
    }
    if (codex.clinicalPearls?.length) {
      const pearls = element("ul");
      for (const pearl of codex.clinicalPearls) pearls.append(multilineText("li", "", pearl));
      details.append(append(element("section", "codex-pearls"), element("h3", "", "Clinical Pearls"), pearls));
    }
    const specimens = (codex.specimenIds ?? []).map((id) => config.specimens.find((item) => item.id === id));
    for (const specimen of specimens) {
      details.append(codexFigure(specimen));
    }
    const refs = element("ul", "codex-references");
    for (const reference of codex.references) refs.append(multilineText("li", "", reference));
    append(details, element("h3", "", "References"), refs);
    if (specimens.length) {
      const credits = append(element("ul", "codex-references"), ...specimens.map((specimen) =>
        element("li", "", specimen.title + " — " + specimen.attribution)));
      details.append(append(element("details", "hint"), element("summary", "", "Specimen credits"), credits));
    }
    body.append(details);
  });
  return append(element("div", "codex-panel"), title, body, close);
}
