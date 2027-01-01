import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CHAPTER_IDS, chapterLink, requestedChapter } from "../docs/js/chapter-release.js";
import { loadPracticeCampaign } from "../docs/js/content.js";
import { validateEpisode } from "../docs/js/engine.js";

const file = path => readFile(new URL("../docs/" + path, import.meta.url));
const read = async name => JSON.parse(await file("content/" + name));
const campaign = await loadPracticeCampaign(read, validateEpisode);
const specimens = campaign.episodes.flatMap(episode => episode.encounters.flatMap(e => e.clinical.specimens));

test("chapter links preserve the hosting path and carry only the selected week", () => {
  const base = "https://example.org/physicians-trail/";
  for (const id of CHAPTER_IDS) {
    const result = chapterLink(base + "?playtest=test&chapter=week-02&extra=1#case", id);
    assert.equal(result, base + "?chapter=" + id);
    assert.equal(requestedChapter(result), id);
  }
  assert.throws(() => chapterLink(base, "week-08"), /Unknown chapter/);
});

test("every clinical image has its own description and a source record", async () => {
  assert.deepEqual(campaign.unavailable, []);
  assert.equal(specimens.length, 29);
  assert.equal(new Set(specimens.map(s => s.alt)).size, specimens.length);
  const register = await readFile(new URL("../CLINICAL_REFERENCES.md", import.meta.url), "utf8");
  for (const s of specimens) {
    assert.ok(register.includes("[" + s.assetPath.split("/").pop() + "](docs/" + s.assetPath + ") | " +
      s.width + " × " + s.height + " | " + s.attribution), s.assetPath);
  }
});

// Check the dimensions used to place markers and size the current PNG/JPEG collection.
function dimensions(data) {
  if (data.toString("ascii", 1, 4) === "PNG") return [data.readUInt32BE(16), data.readUInt32BE(20)];
  assert.equal(data.readUInt16BE(0), 0xffd8);
  let offset = 2;
  while (offset + 9 <= data.length && data[offset] === 0xff) {
    const marker = data[offset + 1];
    if ([0xc0, 0xc1, 0xc2].includes(marker)) return [data.readUInt16BE(offset + 7), data.readUInt16BE(offset + 5)];
    if (marker === 0xda) break;
    offset += 2 + data.readUInt16BE(offset + 2);
  }
  assert.fail("Missing JPEG frame header");
}

test("all source dimensions agree with the assets on disk", async () => {
  for (const s of specimens) {
    assert.deepEqual(dimensions(await file(s.assetPath)), [s.width, s.height], s.assetPath);
  }
});

test("each smear site has its own observation and omissions fail validation", () => {
  const week = structuredClone(campaign.episodes.find(e => e.id === "week-03"));
  const sites = week.encounters[1].clinical.specimens.find(s => s.hotspots).hotspots;
  assert.equal(new Set(sites.map(s => s.description)).size, 4);
  for (const site of sites) assert.doesNotMatch(site.description, /malaria|plasmodium|parasite|correct answer/i);
  delete sites[0].description;
  assert.throws(() => validateEpisode(week), /hotspots.*description/);
});
