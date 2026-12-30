import assert from "node:assert/strict";
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ACHIEVEMENT_ART } from "../docs/js/achievements.js";
import { validAnalyticsConfig } from "../docs/js/analytics.js";
import { ART } from "../docs/js/art.js";
import { AUDIO_FILENAME, DEFAULT_AUDIO_MANIFEST } from "../docs/js/audio.js";
import { CHAPTER_IDS, parseChapterRelease } from "../docs/js/chapter-release.js";
import { attachFieldChallenges, loadGameContent } from "../docs/js/content.js";
import { validateContentBundle, validateEpisode } from "../docs/js/engine.js";

const supportFiles = [
  "index.html", "css/game.css", "css/clinical.css", "chapter-release.json", "ranked-config.json", "posthog-config.json",
  "content/demo.json", "content/clinical-demo.json", "content/field-challenges.json",
  "assets/audio/manifest.json", "assets/audio/README.md", "assets/art/portraits/staff/attending.png",
  "setup/RANKED_PLAY.md", "setup/clinical-episode.schema.json", "setup/supabase/202612030001_ranked_trail.sql",
  ...[
    "achievements", "analytics", "app", "art", "assessment-ui", "audio", "audio-cues", "chapter-release",
    "clinical-engine", "clinical-review", "clinical-schema", "clinical-ui", "content", "engine", "evaluation",
    "lab-results", "learning-ui", "milestone-ui", "missed-review", "notebook", "profile", "ranked-client",
    "ranked-ui", "renderer", "state", "storage", "teaching-ui", "ui", "workstation",
  ].map(name => "js/" + name + ".js"),
];

async function inventory(root, prefix = "") {
  const paths = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) paths.push(...await inventory(root, path + "/"));
    else {
      assert.ok(entry.isFile(), "Expected a regular file: " + path);
      paths.push(path);
    }
  }
  return paths.sort();
}

export function checkFinals(bundle, book) {
  const ids = new Set();
  assert.deepEqual(Object.keys(book).sort(), CHAPTER_IDS, "Unexpected or missing Final Challenge week");
  for (const episode of bundle.episodes) {
    const cases = book[episode.id];
    assert.deepEqual(Object.keys(cases).sort(), episode.encounters.map(e => e.id).sort(),
      "Unexpected or missing Final Challenge in " + episode.id);
    for (const { id, clinical } of episode.encounters) {
      const final = cases[id];
      assert.ok(final && final === clinical.finalChallenge, "Missing or shadowed Final Challenge: " + id);
      assert.ok(final.id !== "placeholder-challenge" && !ids.has(final.id), "Invalid or reused Final Challenge ID: " + final.id);
      ids.add(final.id);
    }
  }
}

function audioFiles(manifest, files) {
  const paths = [];
  for (const [group, folder] of [["music", "music"], ["effects", "sfx"]]) {
    for (const [slot, entry] of Object.entries(manifest[group])) {
      assert.ok(Object.hasOwn(DEFAULT_AUDIO_MANIFEST[group], slot), "Unknown audio slot: " + slot);
      assert.equal(typeof entry.enabled, "boolean", "Invalid audio setting: " + slot);
      assert.match(entry.file, AUDIO_FILENAME, "Invalid audio filename: " + slot);
      const path = "assets/audio/" + folder + "/" + entry.file;
      if (entry.enabled || files.has(path)) paths.push(path);
    }
  }
  return paths;
}

async function practiceFiles(source) {
  assert.ok((await lstat(source)).isDirectory(), "Expected an ordinary docs directory");
  const paths = await inventory(source);
  const files = new Map();
  // Parse and write the same bytes. Never follow a path supplied by a content file.
  for (const path of paths) {
    const bytes = await readFile(join(source, path));
    assert.ok(bytes.length, "Empty practice file: " + path);
    files.set(path, bytes);
  }
  const json = path => {
    assert.ok(files.has(path), "Missing " + path);
    return JSON.parse(files.get(path));
  };
  assert.deepEqual(json("ranked-config.json"), { enabled: false }, "Public practice requires ranked play disabled and no credentials");
  assert.ok(validAnalyticsConfig(json("posthog-config.json")), "Invalid public analytics configuration");
  parseChapterRelease(json("chapter-release.json"));
  json("setup/clinical-episode.schema.json");
  const expected = new Set([
    ...supportFiles, ...Object.values(ART).map(art => art.path), ...Object.values(ACHIEVEMENT_ART),
    ...audioFiles(json("assets/audio/manifest.json"), files),
  ]);
  const bundle = await loadGameContent(name => json("content/" + name));
  const book = json("content/field-challenges.json");
  validateContentBundle(attachFieldChallenges(bundle, book));
  checkFinals(bundle, book);
  assert.deepEqual(bundle.episodeFiles, CHAPTER_IDS.map(id => id + ".json"));
  assert.deepEqual(bundle.episodes.map(e => e.id), CHAPTER_IDS);
  for (const episode of bundle.episodes) {
    assert.equal(episode.encounters.length, 2, "Expected two patients for " + episode.id);
    for (const encounter of episode.encounters) assert.equal(encounter.clinical.mode, "clinical");
  }
  for (const { slot, episodeId } of bundle.campaign) assert.equal(episodeId, CHAPTER_IDS[slot - 1]);
  for (const file of bundle.episodeFiles) expected.add("content/" + file);

  const demo = validateEpisode(json("content/clinical-demo.json"));
  for (const episode of [...bundle.episodes, demo]) {
    const scenes = [episode.introScene, episode.transitionScene, episode.debriefScene];
    for (const { clinical, scene } of episode.encounters) {
      scenes.push(scene, ...clinical.dialogue.nodes);
      for (const specimen of clinical.specimens) expected.add(specimen.assetPath);
      const illustration = clinical.codex?.illustration;
      if (illustration) assert.ok(Object.hasOwn(ART, illustration), "Unknown illustration: " + illustration);
    }
    for (const scene of scenes.filter(Boolean)) {
      for (const key of [scene.art, scene.portrait].filter(Boolean)) {
        assert.ok(Object.hasOwn(ART, key), "Unknown artwork: " + key);
      }
    }
  }
  for (const path of expected) assert.ok(files.has(path), "Missing practice file: " + path);
  for (const path of paths) assert.ok(expected.has(path), "Unexpected practice file: " + path);
  return files;
}

export async function buildPractice(source) {
  const payloads = await practiceFiles(source);
  const directory = await mkdtemp(join(tmpdir(), "physicians-trail-"));
  try {
    for (const [name, bytes] of payloads) {
      const path = join(directory, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes, { flag: "wx" });
      assert.ok(bytes.equals(await readFile(path)), "Copy differs: " + name);
    }
    const files = [...payloads.keys()];
    assert.deepEqual(await inventory(directory), files);
    return { directory, files };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
