import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Never fall back to packaging a previous snapshot in an authoring checkout.
const authoring = ["public", "ASSET_MANIFEST.json", "release-approvals.json"];
const present = authoring.filter(name => existsSync(new URL("../" + name, import.meta.url)));
const args = process.argv.slice(2);
if (present.length) {
  const missing = authoring.filter(name => !present.includes(name));
  if (missing.length) throw new Error("Incomplete authoring workspace. Missing " + missing.join(", "));
  if (args.length) throw new Error("Run the practice smoke test in a separate public checkout.");
  await import("./build-approved-pages.js");
} else {
  if (args.length && (args.length !== 1 || args[0] !== "--smoke")) {
    throw new Error("Usage: node scripts/build-pages.js [--smoke]");
  }
  await import("./check-course-content.js");
  const { buildPractice } = await import("./practice-pages.js");
  const source = fileURLToPath(new URL("../docs/", import.meta.url));
  const { directory, files } = await buildPractice(source);
  console.log("Verified " + files.length + " practice files in " + directory);
  if (args.includes("--smoke")) {
    try {
      const { smoke } = await import("./smoke-pages.js");
      await smoke(directory, files);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
