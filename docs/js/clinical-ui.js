import { artImage } from "./art.js";
import { assessmentForm } from "./assessment-ui.js";
import {
  assessments, availableSpecimens, availableTask, canCompleteClinical, chartFindings,
  CHART_LIMIT, CLINICAL_TABS, eligible, labResults, scoreSummary, unlockedTopic,
} from "./clinical-engine.js";
import { CHALLENGE_TYPES, CODEX_SECTIONS, INVESTIGATION_CATEGORIES } from "./clinical-schema.js";
import { append, button, element, heading, scene } from "./ui.js";
import { imageWorkstation, specimenImage } from "./workstation.js";

function panelHeading(title) {
  const name = element("h2", "panel-title", title);
  name.tabIndex = -1;
  name.dataset.clinicalPanelHeading = "true";
  return name;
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
      result.append(element("p", "", finding.text));
    }
    if (item.testIds?.length) result.append(element("p", "", "See the readings in the Lab and field notebook."));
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

function labTables(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.panel)) groups.set(row.panel, []);
    groups.get(row.panel).push(row);
  }
  const section = element("div", "lab-tables");
  if (!rows.length) return append(section, element("p", "muted-copy", "Test readings will appear here as they become available."));
  for (const [panel, results] of groups) {
    const table = element("table", "lab-table");
    const header = append(element("tr"), ...["Test", "Result", "Unit", "Reference", "Flag"].map((name) => {
      const cell = element("th", "", name);
      cell.scope = "col";
      return cell;
    }));
    const body = element("tbody");
    for (const row of results) {
      const label = element("th", "", row.label);
      label.scope = "row";
      const flag = element("span", "lab-flag", row.flag);
      flag.dataset.resultFlag = row.flag.toLowerCase();
      body.append(append(element("tr"), label,
        element("td", "", row.result === null ? "—" : String(row.result)),
        element("td", "", row.unit ?? "—"), element("td", "", row.reference),
        append(element("td"), flag),
      ));
    }
    append(table, element("caption", "", panel), append(element("thead"), header), body);
    const scroller = append(element("div", "lab-scroll"), table);
    scroller.tabIndex = 0;
    scroller.setAttribute("role", "region");
    scroller.setAttribute("aria-label", panel + " results");
    section.append(scroller);
  }
  return section;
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
  if (!findings.size && !tests.length && !specimens.length) append(body, element("p", "muted-copy", "Investigation results will appear here."));

  for (const [category, list] of findings) {
    const entries = element("ul", "note-list");
    for (const finding of list) {
      entries.append(append(element("li", "note"), element("p", "note-title", finding.title), element("p", "note-text", finding.text)));
    }
    body.append(collapsible(INVESTIGATION_CATEGORIES[category], entries, key + category, ctx.chartSections));
  }
  if (tests.length && full) body.append(collapsible("Laboratory results", labTables(tests), key + "lab-results", ctx.chartSections, true));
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
      textarea.maxLength = CHART_LIMIT;
      textarea.value = ctx.progress[field];
      textarea.disabled = !editable;
      if (editable) textarea.addEventListener("input", () => ctx.action("edit-chart", { field, value: textarea.value }));
      learner.append(append(element("label", "chart-field"), element("span", "", label), textarea));
    }
    body.append(collapsible("Your notes", learner, key + "notes", ctx.chartSections));
  }
  chart.append(body);
  if (!full) chart.append(button("Open full notebook", ctx.openChart, { className: "game-button", icon: "notebook", focusKey: "open-chart" }));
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
  const imageTasks = ctx.config.challenges.filter((task) => task.specimenId === specimen.id && availableTask(ctx.config, ctx.progress, task));
  const imageTask = imageTasks.find(({ id }) => id === ctx.progress.challengeId) ??
    imageTasks.find(({ id }) => !ctx.progress.review[id]?.correct) ?? imageTasks[0];
  const assessment = imageTask ? assessmentForm(imageTask, ctx.progress,
    (response) => ctx.action("submit", { id: imageTask.id, response })) : null;
  const hotspots = imageTask?.interaction === "hotspot" && !ctx.progress.review[imageTask.id]?.correct
    ? (specimen.hotspots ?? []).filter((marker) => eligible(marker, ctx.progress) && imageTask.options.some(({ id }) => id === marker.id))
    : [];
  append(panel, picker, imageWorkstation(specimen, ctx.progress, hotspots, assessment?.choose));
  if (ctx.config.mode === "clinical" && ctx.episode.introScene) {
    panel.append(element("p", "specimen-credit", "Original image: " + specimen.width + " × " + specimen.height + " pixels. Zoom enlarges the original view."));
  }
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
    case "investigation":
      return append(panel, panelHeading("Investigate the case"),
        element("p", "muted-copy", ctx.config.investigations.some((item) => item.dialogueOnly)
          ? "History is recorded in Dialogue. Review other available findings here."
          : "Choose observations in any available order. Findings are logged once."),
        investigations(ctx, (item) => item.category !== "labs" && item.category !== "imaging" && !item.dialogueOnly));
    case "laboratory":
      return append(panel, panelHeading("Laboratory"),
        investigations(ctx, (item) => item.category === "labs"),
        ctx.config.labNote && element("p", "muted-copy", ctx.config.labNote),
        labTables(labResults(ctx.config, ctx.progress)));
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

export function clinicalEncounter(ctx) {
  const page = element("section", "clinical-encounter");
  const training = ctx.config.mode === "training";
  const nav = element("nav", "clinical-nav");
  nav.setAttribute("aria-label", "Encounter workspaces");
  for (const [id, label] of Object.entries(CLINICAL_TABS)) {
    const control = button(label, () => ctx.action("tab", { id }), { className: "game-button", focusKey: "workspace-" + id });
    if (ctx.progress.tab === id) control.setAttribute("aria-current", "page");
    nav.append(control);
  }
  const summary = scoreSummary(ctx.progress);
  const required = assessments(ctx.config).filter((task) => !task.optional || task.id === ctx.config.diagnosis.id);
  const cleared = required.filter((task) => ctx.progress.review[task.id]?.correct).length;
  const ready = canCompleteClinical(ctx.config, ctx.progress);
  const progress = append(element("div", "paper progress-card"),
    element("h2", "panel-title", "Encounter progress"),
    element("p", "xp-total", summary.xp + " XP"),
    element("p", "chart-count", cleared + " of " + required.length + " required assessments mastered"),
    element("p", "chart-count", "First attempts: " + summary.firstCorrect + " correct of " + summary.attempted),
    button("Finish encounter", () => ctx.action("complete"), {
      className: "game-button amber-button", disabled: !ready, focusKey: "finish-encounter",
    }),
  );
  const layout = append(element("div", "clinical-layout"), append(element("div", "clinical-primary"), nav, workspace(ctx)),
    append(element("aside", "clinical-sidebar"), clinicalChart(ctx), progress));
  const patient = ctx.episode.encounters.length === 2 ? " · Patient " + (ctx.encounterIndex === 0 ? "A" : "B") : "";
  return append(page, heading(training ? "Fictional training encounter · Nonclinical" : "Week " + ctx.episode.week + patient,
    ctx.encounter.title, ctx.encounter.vignette), layout);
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
    append(details, element("summary", "", codex.title), artImage(codex.illustration, { className: "codex-art" }));
    for (const [key, label] of Object.entries(CODEX_SECTIONS)) {
      append(details, element("h3", "", label), element("p", "", codex[key]));
    }
    if (codex.clinicalPearls?.length) {
      const pearls = element("ul");
      for (const pearl of codex.clinicalPearls) pearls.append(element("li", "", pearl));
      details.append(append(element("section", "codex-pearls"), element("h3", "", "Clinical Pearls"), pearls));
    }
    for (const id of codex.specimenIds ?? []) {
      const specimen = config.specimens.find((item) => item.id === id);
      details.append(append(element("figure", "codex-specimen"), specimenImage(specimen),
        element("figcaption", "", specimen.title + " · " + specimen.attribution)));
    }
    const refs = element("ul", "codex-references");
    for (const reference of codex.references) refs.append(element("li", "", reference));
    append(details, element("h3", "", "References"), refs);
    body.append(details);
  });
  return append(element("div", "codex-panel"), title, body, close);
}
