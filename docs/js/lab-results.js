import { append, button, element, multilineText } from "./ui.js";

const panelNames = {
  cbc: "Complete Blood Count (CBC)",
  reticulocytes: "Reticulocyte Studies",
  bmp: "Basic Metabolic Panel (BMP)",
  renal: "Renal Chemistry",
  hemolysis: "Hemolysis Studies",
  iron: "Iron Studies",
  coagulation: "Coagulation Studies",
  liver: "Liver Function Tests",
  urinalysis: "Urinalysis",
  urineChemistry: "Urine Chemistry",
  serology: "Immunologic and Serologic Studies",
  microbiology: "Microbiology",
  specialized: "Specialized Diagnostic Testing",
  imaging: "Imaging Reports",
};

const panelAliases = new Map([
  ["cbc", panelNames.cbc],
  ["complete blood count", panelNames.cbc],
  ["urinalysis", panelNames.urinalysis],
  ["cbc and differential", panelNames.cbc],
  ["initial cbc", panelNames.cbc + " · Initial"],
  ["bmp", panelNames.bmp],
  ["renal chemistry", panelNames.renal],
  ["kidney chemistry", panelNames.renal],
  ["arrival chemistry", "Chemistry · Arrival"],
  ["arrival urinalysis", panelNames.urinalysis + " · Arrival"],
  ["serology", panelNames.serology],
]);

// These legacy labels collected multiple test types into one chart section.
const mixedPanels = new Set([
  "cbc and hemolysis", "repeat cbc and radiology report", "renal and coagulation studies",
  "microbiology and later reports", "urine and hemolysis records", "renal screening",
  "urinary protein and infection records", "next-morning renal and urine studies",
  "trauma workup record", "kidney chemistry and urine", "parallel source records",
  "transplant follow-up record",
]);

function testPanel({ id, label, unit }) {
  const name = label.toLowerCase();
  if (/hemosiderin|immunofixation|hemoglobin fractionation|adamts13/.test(name)) return panelNames.specialized;
  if (/^urine protein/.test(name) && unit === "g/24 h") return panelNames.urineChemistry;
  if (/^ua(?:-|$)/.test(id) || /^(urine |urinary |dipstick |sediment |dysmorphic red cells|hematuria|casts|white cell casts|red cell casts)/.test(name)) return panelNames.urinalysis;
  if (/reticulocyt/.test(name)) return panelNames.reticulocytes;
  if (/^(hemoglobin|hematocrit|mean corpuscular |red blood cell count|wbc |white blood cell count|absolute neutrophil count|platelet|differential)/.test(name)) return panelNames.cbc;
  if (/^(lactate dehydrogenase|ldh|haptoglobin|(?:total|direct|indirect) bilirubin|direct antiglobulin)/.test(name)) return panelNames.hemolysis;
  if (/^(pt|ptt|inr|d-dimer|fibrinogen)(?:\b|$)/.test(name)) return panelNames.coagulation;
  if (/^(bun|creatinine|serum creatinine|blood urea nitrogen)(?:\b|$)/.test(name)) return panelNames.renal;
  if (/^(sodium|potassium|chloride|bicarbonate|glucose|calcium)(?:\b|$)/.test(name)) return panelNames.bmp;
  if (/^(ferritin|serum iron|transferrin|total iron-binding capacity)(?:\b|$)/.test(name)) return panelNames.iron;
  if (/^(alt|ast|alp|alkaline phosphatase|ggt|albumin)(?:\b|$)/.test(name)) return panelNames.liver;
  if (/^(hiv testing|anti-gbm|c-anca|p-anca|complement)/.test(name)) return panelNames.serology;
  if (/culture|^shiga toxin/.test(name)) return panelNames.microbiology;
  if (/radiograph|^ct report|^abdominal ct$|^mri$/.test(name)) return panelNames.imaging;
  return null;
}

function panelFor(row, investigations) {
  const authored = row.panel?.trim() || "";
  const key = authored.toLowerCase();
  if (key && key !== "individual tests" && !mixedPanels.has(key)) return panelAliases.get(key) ?? authored;
  const inferred = testPanel(row);
  // Bilirubin can belong to either workup. Use the documented order when present.
  if (inferred === panelNames.hemolysis && /\bbilirubin\b/i.test(row.label) &&
      investigations.some((item) => item.testIds?.includes(row.id) && /^(?:(?:review|order) (?:the )?)?liver (?:function tests|panel)$/i.test(item.label))) {
    return panelNames.liver;
  }
  if (key === "repeat cbc and radiology report" && inferred === panelNames.cbc) return inferred + " · Repeat";
  if (key === "next-morning renal and urine studies" && inferred) return inferred + " · Next morning";
  return inferred ?? (key && key !== "individual tests" ? authored : "Additional Laboratory Results");
}

export function groupLabResults(rows, investigations = []) {
  const panels = new Map();
  for (const row of rows) {
    const panel = panelFor(row, investigations);
    if (!panels.has(panel)) panels.set(panel, []);
    panels.get(panel).push(row);
  }
  return panels;
}

// Only compare explicitly timed studies within one encounter. A repeated label
// alone could describe different specimens or two undated referral reports.
const series = {
  "week-01-patient-b": {
    times: ["5 months earlier", "Arrival"],
    pairs: [["cr-baseline", "cr", "Creatinine"]],
  },
  "week-02-patient-a": {
    times: ["Initial", "Repeat"],
    pairs: [
      ["panel-1-result-1", "panel-3-result-1"], ["initial-hematocrit", "repeat-hematocrit"],
      ["initial-mcv", "repeat-mcv"], ["panel-1-result-2", "panel-3-result-2"],
      ["panel-1-result-4", "repeat-platelets"],
    ],
  },
  "week-02-patient-b": {
    times: ["5 days earlier", "Arrival"],
    pairs: [["amy-baseline-creatinine", "panel-2-result-2", "Creatinine"]],
  },
  "week-05-patient-a": {
    times: ["Arrival", "Next morning"],
    pairs: [
      ["panel-1-result-1", "panel-3-result-1"], ["panel-1-result-2", "panel-3-result-2"],
      ["arrival-ck", "morning-ck"], ["arrival-sodium", "morning-sodium"],
      ["arrival-potassium", "morning-potassium"], ["arrival-bicarbonate", "morning-bicarbonate"],
      ["panel-2-result-3", "panel-3-result-3"], ["panel-2-result-5", "panel-3-result-4"],
    ],
  },
  "week-07-patient-b": {
    times: ["3 months earlier", "Today"],
    pairs: [["creatinine-prior", "panel-2-result-1", "Creatinine"], ["egfr-prior", "egfr-today", "Estimated GFR"]],
  },
};

export function compareLabs(encounterId, rows) {
  const schedule = series[encounterId];
  const pairs = [];
  const byId = new Map(rows.map(row => [row.id, row]));
  for (const [first, second, name] of schedule?.pairs ?? []) {
    const a = byId.get(first);
    const b = byId.get(second);
    if (a?.result == null || b?.result == null || a.unit !== b.unit) continue;
    if (name ? ![a, b].every(row => row.label.startsWith(name)) : a.label !== b.label) continue;
    pairs.push({ label: name ?? a.label, values: [a, b] });
  }
  return { times: schedule?.times, pairs };
}

export const isAbnormal = row => ["High", "Low", "Abnormal"].includes(row.flag);

function resultTable(title, columns, entries) {
  const table = element("table", columns.length > 1 ? "lab-table lab-comparison" : "lab-table");
  table.setAttribute("aria-label", title);
  const header = element("tr");
  for (const name of ["Test", ...columns]) {
    const cell = element("th", "", name);
    cell.scope = "col";
    header.append(cell);
  }
  const body = element("tbody");
  for (const { label, values } of entries) {
    const test = element("th", "", label);
    test.scope = "row";
    const row = append(element("tr", "lab-result"), test);
    const sameReference = values.every(value => value.reference === values[0].reference);
    const reference = value => multilineText("span", "lab-reference", "Ref. " + value.reference);
    if (sameReference) test.append(reference(values[0]));
    if (values.length === 1) row.dataset.testId = values[0].id;
    for (const [index, value] of values.entries()) {
      const flag = element("span", "lab-flag", value.flag);
      flag.dataset.resultFlag = value.flag.toLowerCase();
      const result = value.result == null ? "—" : [value.result, value.unit].join(" ").trim();
      const cell = multilineText("td", "", result);
      if (values.length > 1) {
        const time = element("span", "lab-time", columns[index]);
        time.setAttribute("aria-hidden", "true");
        cell.prepend(time);
      }
      if (!sameReference) cell.append(reference(value));
      row.append(append(cell, element("br"), flag));
    }
    body.append(row);
  }
  return append(table, append(element("thead"), header), body);
}

// View preferences belong to the current patient and surface, never the save.
const views = new WeakMap();

export function labTables(rows, ctx, surface) {
  const section = element("div", "lab-tables");
  if (!rows.length) return append(section, element("p", "muted-copy", "Test readings will appear here as they become available."));
  const abnormal = rows.filter(isAbnormal);
  const pending = rows.filter(row => row.flag === "Pending").length;
  const { times, pairs } = compareLabs(ctx.encounter.id, rows);
  if (!views.has(ctx.progress)) views.set(ctx.progress, {});
  const patient = views.get(ctx.progress);
  // New or newly released results must never be hidden by a previous filter.
  const signature = JSON.stringify(rows.map(row => [row.id, row.flag]));
  if (patient[surface]?.signature !== signature) {
    patient[surface] = { signature, mode: "All", All: new Map(), Abnormal: new Map() };
  }
  const view = patient[surface];
  const filters = element("div", "lab-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Lab view");
  const modes = [["All", rows.length], ["Abnormal", abnormal.length]];
  if (pairs.length) modes.push(["Compare", pairs.length]);
  for (const [mode, count] of modes) {
    const control = button(mode + " (" + count + ")", () => {
      view.mode = mode;
      render();
    }, { className: "lab-filter" });
    control.dataset.mode = mode;
    filters.append(control);
  }
  const status = element("p", "lab-status");
  status.setAttribute("role", "status");
  const jump = element("select", "lab-jump");
  jump.setAttribute("aria-label", "Jump to panel");
  const panels = element("div", "lab-panels");
  const toggle = button("", () => {
    const expand = !allOpen();
    for (const panel of panels.children) panel.open = expand;
    syncToggle();
  }, { className: "chart-link" });
  const tools = append(element("div", "lab-tools"), jump, toggle);
  append(section, filters, status, tools, panels);

  function allOpen() {
    return !panels.querySelector("details:not([open])");
  }
  function syncToggle() {
    toggle.querySelector(".button-label").textContent = allOpen() ? "Collapse all" : "Expand all";
  }
  function reveal(panel, target = panel.querySelector("summary")) {
    panel.open = true;
    if (target.tagName !== "SUMMARY") target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }
  jump.addEventListener("change", () => {
    const panel = panels.children[jump.selectedIndex - 1];
    jump.selectedIndex = 0;
    if (panel) reveal(panel);
  });
  section.addEventListener("reveal-result", event => {
    view.mode = "All";
    render();
    const row = [...panels.querySelectorAll("[data-test-id]")].find(r => r.dataset.testId === event.detail);
    if (row) reveal(row.closest("details"), row);
  });

  function render() {
    const mode = view.mode;
    for (const control of filters.children) control.setAttribute("aria-pressed", String(control.dataset.mode === mode));
    panels.replaceChildren();
    tools.hidden = true;
    if (mode === "Compare") {
      status.textContent = "Paired results only. Choose All for the full record.";
      panels.append(resultTable("Results over time", times, pairs));
      return;
    }
    const filtered = mode === "Abnormal";
    const visible = filtered ? abnormal : rows;
    status.textContent = filtered
      ? visible.length + " of " + rows.length + " results · High, low or abnormal only. Choose All for the full record."
      : rows.length + (rows.length === 1 ? " result" : " results") + " · " + abnormal.length + " abnormal";
    if (pending) status.textContent += filtered ? " " + pending + " pending hidden." : " · " + pending + " pending";
    const groups = groupLabResults(visible, ctx.config.investigations);
    tools.hidden = groups.size < 2;
    jump.replaceChildren(element("option", "", "Jump to panel…"));
    for (const [name, results] of groups) {
      const count = results.filter(isAbnormal).length;
      const waiting = results.filter(row => row.flag === "Pending").length;
      const summary = element("summary", "", name);
      const info = [results.length + (results.length === 1 ? " test" : " tests")];
      if (count && !filtered) info.push(count + " abnormal");
      if (waiting) info.push(waiting + " pending");
      summary.append(element("span", "panel-count", info.join(" · ")));
      const detail = append(element("details", "lab-panel"), summary,
        resultTable(name, ["Result"], results.map(row => ({ label: row.label, values: [row] }))));
      detail.open = view[mode].get(name) ?? (filtered || !panels.childElementCount);
      detail.addEventListener("toggle", () => {
        if (!panels.contains(detail)) return;
        view[mode].set(name, detail.open);
        syncToggle();
      });
      panels.append(detail);
      jump.append(element("option", "", name));
    }
    syncToggle();
  }
  render();
  return section;
}
