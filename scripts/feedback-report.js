import { readFile, readdir, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { attempted, feedbackQuestions, FEEDBACK_FORMAT } from "../docs/js/evaluation.js";

// Limits for this file format, including diagnosis questions. Older files must
// keep their original interpretation if the course changes.
const limits = [13, 12, 12, 12, 12, 12, 11];
const minimum = 5;
const countKeys = ["completed", "firstTry", "afterRetry", "unresolved", "prior", "finals", "correctFinals"];
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);

export function validFeedback(record) {
  if (!object(record) || record.format !== FEEDBACK_FORMAT || !["practice", "playtest"].includes(record.mode) ||
      !Number.isInteger(record.week) || record.week < 1 || record.week > limits.length ||
      Object.keys(record).some(key => !["format", "mode", "week", "feedback", "counts"].includes(key))) return false;
  const questions = feedbackQuestions(record.week);
  if (!object(record.feedback) || !Object.keys(record.feedback).length ||
      Object.entries(record.feedback).some(([key, value]) =>
        !questions.some(q => q.id === key && q.choices.includes(value)))) return false;
  if (!Object.hasOwn(record, "counts")) return true;
  const c = record.counts;
  return object(c) && Object.keys(c).length === countKeys.length &&
    countKeys.every(key => Object.hasOwn(c, key) && Number.isSafeInteger(c[key]) && c[key] >= 0) &&
    c.completed <= 2 && c.finals <= 2 && c.correctFinals <= c.finals &&
    attempted(c) <= limits[record.week - 1] && c.completed + c.finals + attempted(c) > 0;
}

function practiceMetrics(records) {
  const counts = records.map(r => r.counts).filter(Boolean);
  const rows = [];
  function metric(label, numerator, denominator) {
    const contributors = counts.filter(c => denominator(c) > 0);
    if (contributors.length < minimum) return;
    const sum = field => contributors.reduce((n, c) => n + field(c), 0);
    rows.push("- " + label + " · " + sum(numerator) + " / " + sum(denominator) +
      " (" + contributors.length + " files)");
  }
  metric("Cases completed", c => c.completed, () => 2);
  metric("First try correct", c => c.firstTry, c => attempted(c) - c.prior);
  metric("Initial misses corrected", c => c.afterRetry, c => c.afterRetry + c.unresolved);
  metric("Mastery items solved", c => attempted(c) - c.unresolved, attempted);
  metric("Final Challenges correct", c => c.correctFinals, c => c.finals);
  return rows;
}

export function summarizeFeedback(records) {
  if (!records.length || !records.every(validFeedback)) throw new Error("Expected valid weekly feedback files.");
  const lines = ["# The Physician’s Trail · Voluntary feedback", "",
    "Counts describe submitted files, not unique students. Each item needs at least five contributing files.",
    "Practice results pool attempted items. A correct retry alone does not establish retention."];
  for (const mode of ["practice", "playtest"]) {
    for (let week = 1; week <= limits.length; week++) {
      const group = records.filter(r => r.mode === mode && r.week === week);
      if (!group.length) continue;
      lines.push("", "## Week " + week + " · " + mode, "");
      if (group.length < minimum) {
        lines.push("Fewer than five files. Results withheld.");
        continue;
      }
      lines.push(group.length + " files received.");
      for (const q of feedbackQuestions(week)) {
        const responses = group.map(r => r.feedback[q.id]).filter(Boolean);
        if (responses.length < minimum) continue;
        lines.push("", "### " + q.prompt + " (" + responses.length + " responses)", "");
        for (const choice of q.choices) {
          lines.push("- " + choice + " · " + responses.filter(value => value === choice).length);
        }
      }
      const metrics = practiceMetrics(group);
      if (metrics.length) lines.push("", "### Optional practice counts", "", ...metrics);
    }
  }
  return lines.join("\n") + "\n";
}

export async function reportFromFolder(folder) {
  const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
  const directory = await realpath(folder);
  const path = relative(root, directory);
  if (!isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep)) {
    throw new Error("Keep the feedback folder outside this repository.");
  }
  const records = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.name.toLowerCase().endsWith(".json")) continue;
    const file = join(directory, entry.name);
    if (!entry.isFile() || (await stat(file)).size > 4096) throw new Error("Expected small, regular feedback files.");
    records.push(JSON.parse(await readFile(file, "utf8")));
  }
  return summarizeFeedback(records);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error("Usage: node scripts/feedback-report.js PRIVATE_FOLDER");
    process.exitCode = 1;
  } else {
    try {
      process.stdout.write(await reportFromFolder(process.argv[2]));
    } catch {
      // Avoid logging filenames, file contents or paths that could identify participants.
      console.error("No report created. Use a folder outside this repository containing only valid feedback JSON files.");
      process.exitCode = 1;
    }
  }
}
