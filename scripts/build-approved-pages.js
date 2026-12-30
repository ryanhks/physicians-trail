import assert from "node:assert/strict";
import { copyFile, lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ACHIEVEMENT_ART } from "../public/js/achievements.js";
import { validAnalyticsConfig } from "../public/js/analytics.js";
import { ART } from "../public/js/art.js";
import { AUDIO_FILENAME, DEFAULT_AUDIO_MANIFEST } from "../public/js/audio.js";
import { DEFAULT_CHAPTER_RELEASE } from "../public/js/chapter-release.js";
import { attachFieldChallenges, episodeFiles, loadGameContent } from "../public/js/content.js";
import { validateContentBundle } from "../public/js/engine.js";
import { assertApprovedBytes, assertReleasable, clinicalApprovals, publishedCatalogue } from "./release-policy.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "public");
const output = join(root, "docs");
const runtimeFiles = [
  "assets/audio/README.md",
  "index.html",
  "content/demo.json",
  "content/field-challenges.json",
  ...Object.values(ACHIEVEMENT_ART),
  "css/game.css",
  "css/clinical.css",
  "js/analytics.js",
  "js/app.js",
  "js/art.js",
  "js/audio.js",
  "js/audio-cues.js",
  "js/chapter-release.js",
  "js/achievements.js",
  "js/assessment-ui.js",
  "js/clinical-engine.js",
  "js/clinical-review.js",
  "js/clinical-schema.js",
  "js/clinical-ui.js",
  "js/content.js",
  "js/engine.js",
  "js/evaluation.js",
  "js/lab-results.js",
  "js/learning-ui.js",
  "js/notebook.js",
  "js/milestone-ui.js",
  "js/missed-review.js",
  "js/teaching-ui.js",
  "js/profile.js",
  "js/ranked-client.js",
  "js/ranked-ui.js",
  "js/renderer.js",
  "js/state.js",
  "js/storage.js",
  "js/ui.js",
  "js/workstation.js",
  "setup/RANKED_PLAY.md",
  "setup/clinical-episode.schema.json",
  "setup/supabase/202612030001_ranked_trail.sql",
];

async function json(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function copy(from, to) {
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
}

async function findArt(path) {
  for (const library of [source, join(root, "art-assets"), join(root, "New folder")]) {
    const candidate = join(library, path);
    try {
      if ((await lstat(candidate)).isFile()) return candidate;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  throw new Error("Missing artwork: " + path);
}

async function listFiles(directory, prefix = "") {
  const files = [];
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix + item.name;
    if (item.isDirectory()) {
      files.push(...await listFiles(join(directory, item.name), relative + "/"));
    } else {
      assert.ok(item.isFile(), "Expected a regular deployment file: " + relative);
      files.push(relative);
    }
  }
  return files;
}

const approvals = clinicalApprovals(await json(join(root, "release-approvals.json")));
const generatedCatalogue = publishedCatalogue(await json(join(source, "content", "demo.json")), approvals);
const approvedContent = new Map();
for (const entry of approvals.values()) {
  const bytes = await readFile(join(source, "content", entry.filename));
  assertApprovedBytes(bytes, entry.contentSha256, entry.filename);
  approvedContent.set(entry.filename, bytes);
}
const readContent = (file) => {
  if (file === "demo.json") return generatedCatalogue;
  if (approvedContent.has(file)) return JSON.parse(approvedContent.get(file));
  return json(join(source, "content", file));
};
const bundle = validateContentBundle(await loadGameContent(readContent));
const pilots = await json(join(source, "content", "field-challenges.json"));
for (const [episodeId, encounterIds] of Object.entries(pilots)) {
  const episode = bundle.episodes.find(({ id }) => id === episodeId);
  for (const id of Object.keys(encounterIds)) {
    assert.ok(episode?.encounters.some((encounter) => encounter.id === id && encounter.clinical), "Unknown Challenge case: " + id);
  }
}
validateContentBundle(attachFieldChallenges(bundle, pilots));
runtimeFiles.push(...episodeFiles(bundle).map((file) => "content/" + file));
const manifest = await json(join(root, "ASSET_MANIFEST.json"));
const artFiles = new Map();
for (const [id, art] of Object.entries(ART)) {
  const entry = manifest[id];
  assert.ok(entry, "Missing artwork in supplied manifest: " + id);
  assert.deepEqual(art, { path: entry.path, width: entry.width, height: entry.height });
  assert.match(art.path, /^assets\/art\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.(?:png|webp)$/);
  artFiles.set(art.path, await findArt(art.path));
}

const specimenFiles = new Map();
for (const episode of bundle.episodes) {
  assertReleasable(episode, approvals);
  const scenes = [episode.transitionScene, episode.debriefScene, ...episode.encounters.map((item) => item.scene)];
  if (episode.introScene) scenes.push(episode.introScene);
  for (const scene of scenes) {
    assert.ok(Object.hasOwn(ART, scene?.art) && Object.hasOwn(ART, scene?.portrait), "Scene references unknown artwork");
  }
  for (const encounter of episode.encounters) {
    if (!encounter.clinical) {
      assert.equal(encounter.specimens.length, 0);
      continue;
    }
    const config = encounter.clinical;
    for (const scene of config.dialogue.nodes) {
      assert.ok(!scene.art || Object.hasOwn(ART, scene.art), "Unknown dialogue background: " + scene.art);
      assert.ok(!scene.portrait || Object.hasOwn(ART, scene.portrait), "Unknown portrait: " + scene.portrait);
    }
    assert.ok(!config.codex?.illustration || Object.hasOwn(ART, config.codex.illustration), "Unknown codex illustration");
    for (const specimen of config.specimens) {
      const asset = join(source, specimen.assetPath);
      assert.ok((await lstat(asset)).isFile(), "Missing specimen: " + specimen.assetPath);
      const bytes = await readFile(asset);
      const approval = approvals.get(episode.id);
      if (approval) assertApprovedBytes(bytes, approval.specimens[specimen.assetPath], specimen.assetPath);
      specimenFiles.set(specimen.assetPath, bytes);
    }
  }
}

const files = [...runtimeFiles, ...artFiles.keys(), ...specimenFiles.keys()];
const chapterSettingsFile = "chapter-release.json";
const rankedSettingsFile = "ranked-config.json";
const analyticsSettingsFile = "posthog-config.json";
const audioRoot = "assets/audio/";
const audioManifestFile = audioRoot + "manifest.json";
const audioFolders = ["music", "sfx"].map((name) => audioRoot + name + "/");
const audioKeepFiles = audioFolders.map((folder) => folder + ".gitkeep");
const expected = [".nojekyll", chapterSettingsFile, rankedSettingsFile, analyticsSettingsFile, audioManifestFile, ...audioKeepFiles, ...files];
await mkdir(output, { recursive: true });
assert.ok((await lstat(output)).isDirectory(), "Expected an ordinary docs directory");
for (const file of await listFiles(output)) {
  if (expected.includes(file)) continue;
  const uploadedAudio = audioFolders.some((folder) => file.startsWith(folder) && AUDIO_FILENAME.test(file.slice(folder.length)));
  assert.ok(uploadedAudio, "The docs directory contains an unexpected file: " + file);
  expected.push(file);
}

// Retain the exact verified clinical bytes through the packaging step.
const payloads = new Map([
  ["content/demo.json", Buffer.from(JSON.stringify(generatedCatalogue, null, 2) + "\n")],
  ["setup/clinical-episode.schema.json", await readFile(join(root, "clinical-episode.schema.json"))],
  ...[...approvedContent].map(([name, bytes]) => ["content/" + name, bytes]),
  ...specimenFiles,
]);
for (const file of files) {
  if (!payloads.has(file)) payloads.set(file, await readFile(artFiles.get(file) ?? join(source, file)));
}
for (const [path, input] of artFiles) {
  const local = join(source, path);
  if (input !== local) await copy(input, local);
}
for (const [file, bytes] of payloads) {
  const target = join(output, file);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, bytes);
}
await writeFile(join(output, ".nojekyll"), "");
async function writeIfMissing(file, contents) {
  const target = join(output, file);
  await mkdir(dirname(target), { recursive: true });
  try {
    await writeFile(target, contents, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}
await writeIfMissing(chapterSettingsFile, JSON.stringify(DEFAULT_CHAPTER_RELEASE, null, 2) + "\n");
await writeIfMissing(rankedSettingsFile, await readFile(join(source, rankedSettingsFile)));
await writeIfMissing(analyticsSettingsFile, JSON.stringify({ enabled: false }, null, 2) + "\n");
assert.ok(validAnalyticsConfig(JSON.parse(await readFile(join(output, analyticsSettingsFile), "utf8"))),
  "Invalid public analytics configuration");
await writeIfMissing(audioManifestFile, JSON.stringify(DEFAULT_AUDIO_MANIFEST, null, 2) + "\n");
for (const path of audioKeepFiles) await writeIfMissing(path, "");

assert.deepEqual((await listFiles(output)).sort(), expected.sort());
for (const file of files) {
  assert.ok(payloads.get(file).equals(await readFile(join(output, file))), "Output differs: " + file);
}
console.log("Verified docs/ with " + artFiles.size + " artwork files, " + specimenFiles.size +
  " specimen assets, and " + runtimeFiles.length + " game files. Approved clinical episodes: " + [...approvals.keys()].join(", "));
