import { attempted, feedbackQuestions, feedbackRecord } from "./evaluation.js";
import { append, button, element } from "./ui.js";

function breakdown(mastery) {
  const rows = [
    ["first", "Correct on first try", mastery.firstTry],
    ["retry", "Correct after retry", mastery.afterRetry],
    ["open", "Still working on", mastery.unresolved],
    ["prior", "Earlier credit · attempt history missing", mastery.prior],
    ["new", "Not attempted", mastery.total - attempted(mastery)],
  ];
  const bar = element("div", "learning-bar");
  bar.setAttribute("aria-hidden", "true");
  const legend = element("dl", "learning-legend");
  for (const [key, label, count] of rows) {
    if (!count && key === "prior") continue;
    const block = element("span", "learning-" + key);
    block.style.flexGrow = String(count);
    bar.append(block);
    const dot = element("span", "learning-" + key);
    legend.append(append(element("div"), append(element("dt"), dot, label), element("dd", "", count)));
  }
  return append(element("div", "learning-breakdown"), bar, legend);
}

function courseSummary(weeks) {
  const summary = append(element("details", "learning-skills"), element("summary", "", "Compare open weeks"));
  for (const week of weeks) {
    const { mastery } = week;
    const solved = mastery.firstTry + mastery.afterRetry + mastery.prior;
    const row = element("div", "learning-comparison");
    const progress = element("progress");
    progress.max = mastery.total;
    progress.value = solved;
    progress.setAttribute("aria-label", "Week " + week.week + " Mastery questions solved");
    append(row, element("strong", "", "Week " + week.week), progress,
      element("span", "", solved + " / " + mastery.total + " solved"));
    if (attempted(mastery)) row.append(element("p", "chart-count",
      mastery.firstTry + " first try · " + mastery.afterRetry + " after retry · " + mastery.unresolved + " unresolved" +
      (mastery.prior ? " · " + mastery.prior + " earlier credit" : "")));
    summary.append(row);
  }
  return summary;
}

function weeklyResults(week) {
  const { mastery, completed, cases, finals, correctFinals } = week;
  const skills = append(element("details", "learning-skills"), element("summary", "", "By skill"));
  for (const [label, counts] of week.skills) {
    if (!attempted(counts)) continue;
    append(skills, element("h4", "", label), breakdown(counts));
  }
  return append(element("div", "learning-week"),
    element("h3", "", "Week " + week.week + " · " + week.title),
    element("p", "muted-copy", completed + " of " + cases + " cases complete"),
    element("h4", "", "Mastery Check · " + mastery.total + " questions"),
    breakdown(mastery),
    attempted(mastery) > 0 && skills,
    element("p", "learning-final", finals
      ? "Final Challenges · " + correctFinals + " correct out of " + finals + " locked"
      : "Final Challenges · No answers locked yet"),
    element("p", "muted-copy", "Walkthroughs and missed-question practice are unscored. Replays keep your original credit."));
}

function feedbackForm(week, playtest) {
  const panel = append(element("details", "learning-feedback"),
    element("summary", "", "Optional feedback for Week " + week.week),
    element("p", "", "Skip any question. Nothing is sent or graded. Closing Learning & feedback clears all responses."));
  const answers = {};
  const preview = element("div", "feedback-preview");
  const invalidate = () => preview.replaceChildren();
  const fields = [];
  for (const { id, prompt, choices } of feedbackQuestions(week.week)) {
    const input = element("select", "match-select");
    input.autocomplete = "off";
    input.append(new Option("Skip", ""), ...choices.map(choice => new Option(choice, choice)));
    input.addEventListener("change", () => {
      answers[id] = input.value;
      show.disabled = !Object.values(answers).some(Boolean);
      invalidate();
    });
    fields.push(input);
    panel.append(append(element("label", "feedback-field"), prompt, input));
  }
  const counts = element("input");
  counts.type = "checkbox";
  counts.autocomplete = "off";
  counts.addEventListener("change", invalidate);
  if (week.completed || attempted(week.mastery) || week.finals) {
    panel.append(append(element("label", "feedback-counts"), counts,
      "Include this week’s case completion, Mastery and Final Challenge counts"));
  }

  const show = button("Preview feedback", () => {
    const record = feedbackRecord(week, answers, counts.checked, playtest);
    if (!record) return;
    const text = JSON.stringify(record, null, 2) + "\n";
    const heading = element("h4", "", "File preview");
    heading.tabIndex = -1;
    const download = button("Download feedback", () => {
      const link = element("a");
      link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      link.download = "trail-week-" + week.week + "-feedback.json";
      preview.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }, { className: "game-button amber-button" });
    preview.replaceChildren(heading, element("pre", "", text),
      element("p", "", "Only the fields above go into the file. Share it yourself only if you choose. Your sharing method may identify you."),
      download);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start" });
  }, { className: "game-button", disabled: true });
  const clear = button("Clear responses", () => {
    for (const input of fields) input.value = "";
    for (const key of Object.keys(answers)) delete answers[key];
    counts.checked = false;
    show.disabled = true;
    invalidate();
    fields[0].focus();
  }, { className: "game-button quiet-button" });
  return append(panel, append(element("div", "feedback-actions"), show, clear), preview);
}

export function learningPanel(weeks, selected, playtest) {
  const title = element("h2", "panel-title", "Learning & feedback");
  title.id = "dialog-title";
  title.tabIndex = -1;
  title.autofocus = true;
  const picker = element("select", "match-select");
  const content = element("div");
  const panels = new Map();
  let completed = 0;
  let total = 0;
  for (const week of weeks) {
    completed += week.completed;
    total += week.cases;
    picker.append(new Option("Week " + week.week + " · " + week.title, week.id, false, selected === week.id));
  }
  function update() {
    const week = weeks.find(item => item.id === picker.value);
    if (!panels.has(week.id)) panels.set(week.id, append(element("div"),
      weeklyResults(week), feedbackForm(week, playtest)));
    content.replaceChildren(panels.get(week.id));
  }
  picker.addEventListener("change", update);
  update();
  return append(element("section", "learning-panel"), title,
    element("p", "learning-total", completed + " of " + total + " cases complete across open weeks"),
    element("p", "muted-copy", (playtest ? "Playtest" : "Practice") + " progress in this browser. Feedback files are never sent automatically."),
    weeks.length > 1 && weeks.some(week => attempted(week.mastery)) && courseSummary(weeks),
    append(element("label", "feedback-field"), "Review a week", picker), content);
}
