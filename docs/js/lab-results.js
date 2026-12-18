import { append, element, multilineText } from "./ui.js";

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

export function labTables(rows, investigations, { compact = false, latestRequest } = {}) {
  const section = element("div", "lab-tables");
  if (!rows.length) return append(section, element("p", "muted-copy", "Test readings will appear here as they become available."));

  const table = element("table", "lab-table");
  table.setAttribute("aria-label", "Laboratory results by panel");
  const columns = ["Test", "Result", "Unit", "Reference", "Flag"];
  const header = append(element("tr"), ...columns.map((name) => {
    const cell = element("th", "", name);
    cell.scope = "col";
    return cell;
  }));
  table.append(append(element("thead"), header));
  const pages = [];
  for (const [panel, results] of groupLabResults(rows, investigations)) {
    const pageSize = compact ? 5 : results.length;
    for (let start = 0; start < results.length; start += pageSize) {
      const label = results.length > pageSize ? panel + " (" + (start + 1) + "–" + Math.min(start + pageSize, results.length) + ")" : panel;
      pages.push({ label, rows: results.slice(start, start + pageSize) });
    }
  }
  for (const page of pages) {
    const { label: panel, rows: results } = page;
    const title = element("th", "lab-panel-title", panel);
    title.scope = "rowgroup";
    title.colSpan = columns.length;
    const body = append(element("tbody"), append(element("tr", "lab-panel-heading"), title));
    for (const row of results) {
      const label = element("th", "", row.label);
      label.scope = "row";
      const flag = element("span", "lab-flag", row.flag);
      flag.dataset.resultFlag = row.flag.toLowerCase();
      body.append(append(element("tr", "lab-result"), label,
        multilineText("td", "", row.result === null ? "—" : String(row.result)),
        element("td", "", row.unit ?? "—"), multilineText("td", "", row.reference),
        append(element("td"), flag)));
    }
    page.body = body;
    table.append(body);
  }
  if (compact && pages.length > 1) {
    const select = element("select", "match-select");
    const latestTests = investigations.find(({ id }) => id === latestRequest)?.testIds ?? [];
    pages.forEach(({ label }, index) => {
      const option = element("option", "", label);
      option.value = String(index);
      select.append(option);
    });
    select.selectedIndex = Math.max(0, pages.findIndex(({ rows }) => rows.some(({ id }) => latestTests.includes(id))));
    const showPanel = () => pages.forEach(({ body }, index) => { body.hidden = index !== select.selectedIndex; });
    select.addEventListener("change", showPanel);
    showPanel();
    section.append(append(element("label", "chart-field lab-panel-select"), element("span", "", "Result panel"), select));
  }
  const scroller = append(element("div", "lab-scroll"), table);
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", "Laboratory panels");
  return append(section, scroller);
}
