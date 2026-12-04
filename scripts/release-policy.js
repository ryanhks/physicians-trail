import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { CHAPTER_IDS } from "../public/js/chapter-release.js";

const digestFormat = /^[a-f0-9]{64}$/;
const slugFormat = /^[a-z][a-z0-9-]*$/;

export function clinicalApprovals(manifest) {
  assert.equal(manifest.version, 1, "Unsupported release approval manifest");
  assert.ok(Array.isArray(manifest.clinicalEpisodes), "Expected per-episode approvals");
  const approvals = new Map();
  for (const entry of manifest.clinicalEpisodes) {
    assert.ok(typeof entry.id === "string" && slugFormat.test(entry.id), "Invalid approved episode ID");
    assert.equal(entry.filename, entry.id + ".json", "Approved episode must have a matching filename");
    assert.ok(!approvals.has(entry.id), "Duplicate clinical approval: " + entry.id);
    assert.ok(typeof entry.approval === "string" && entry.approval.trim(), "Missing release authorization");
    assert.ok(digestFormat.test(entry.contentSha256), "Missing episode hash");
    assert.ok(entry.specimens && typeof entry.specimens === "object" && !Array.isArray(entry.specimens), "Expected an explicit specimen allowlist");
    for (const [path, digest] of Object.entries(entry.specimens)) {
      assert.match(path, /^assets\/specimens\/[a-z0-9-]+\.(?:png|jpe?g|webp|avif)$/);
      assert.ok(digestFormat.test(digest), "Missing specimen hash: " + path);
    }
    approvals.set(entry.id, entry);
  }
  return approvals;
}

export function publishedCatalogue(original, approvals) {
  const catalogue = structuredClone(original);
  catalogue.episodes = [];
  catalogue.episodeFiles = [];
  for (const item of catalogue.campaign) {
    if (item.episodeId) item.title = "Week " + item.slot;
    Object.assign(item, { status: "coming-soon", episodeId: null });
  }
  for (const { id, title, filename, slot } of approvals.values()) {
    const target = catalogue.campaign.find((item) => item.slot === slot);
    assert.ok(target && CHAPTER_IDS[slot - 1] === id, "Invalid approved campaign slot for " + id);
    assert.equal(target.episodeId, null, "Duplicate approved campaign slot: " + slot);
    Object.assign(target, { title, status: "available", episodeId: id });
    catalogue.episodeFiles.push(filename);
  }
  return catalogue;
}

export function assertApprovedBytes(bytes, digest, name) {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, "File differs from its approved release: " + name);
}

export function assertReleasable(episode, approvals) {
  const approval = approvals.get(episode.id);
  if (!approval) {
    assert.equal(episode.releaseStatus, "synthetic-demo", "Clinical approval is required for " + episode.id);
    for (const encounter of episode.encounters) {
      if (encounter.clinical) assert.equal(encounter.clinical.mode, "training", "Unapproved clinical encounter: " + encounter.id);
    }
    return;
  }
  assert.equal(episode.title, approval.title, "Catalogue title differs from the approved episode");
  assert.equal(episode.releaseStatus, "faculty-approved", "The episode must be approved for publication");
  const specimens = new Set();
  for (const encounter of episode.encounters) {
    assert.equal(encounter.reviewStatus, "faculty-approved", "Unapproved encounter: " + encounter.id);
    assert.equal(encounter.clinical?.mode, "clinical", "An approved clinical encounter must use clinical mode");
    for (const { assetPath } of encounter.clinical.specimens) specimens.add(assetPath);
  }
  assert.deepEqual([...specimens].sort(), Object.keys(approval.specimens).sort(), "Specimen list differs from the approved release");
}
