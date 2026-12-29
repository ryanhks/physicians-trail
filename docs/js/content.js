const episodeFilename = /^[a-z][a-z0-9-]*\.json$/;

export function episodeFiles(catalog) {
  const files = catalog.episodeFiles ?? [];
  if (!Array.isArray(files) || !files.every((name) => typeof name === "string" && name !== "demo.json" && episodeFilename.test(name)) ||
      new Set(files).size !== files.length) {
    throw new Error("content/demo.json: episodeFiles must list unique, relative episode JSON filenames.");
  }
  return files;
}

export async function loadGameContent(readJson) {
  const catalog = await readJson("demo.json");
  if (!catalog || !Array.isArray(catalog.episodes)) throw new Error("content/demo.json: episodes must be an array.");
  const extraEpisodes = await Promise.all(episodeFiles(catalog).map(readJson));
  return { ...catalog, episodes: [...catalog.episodes, ...extraEpisodes] };
}
export function attachFieldChallenges(bundle, challenges = {}) {
  for (const episode of bundle.episodes) {
    for (const encounter of episode.encounters) {
      const pilot = challenges?.[episode.id]?.[encounter.id];
      if (pilot && encounter.clinical && !encounter.clinical.finalChallenge) {
        encounter.clinical.finalChallenge = pilot;
      }
    }
  }
  return bundle;
}

// The published campaign has a required final question for every patient.
// Isolate a failed chapter without hydrating its save against incomplete data.
export async function loadPracticeCampaign(readJson, validateEpisode) {
  const [catalog, challenges] = await Promise.all([
    readJson("demo.json"),
    readJson("field-challenges.json").catch(() => {
      throw new Error("The Final Challenges could not load. Your saved progress is unchanged.");
    }),
  ]);
  const files = episodeFiles(catalog);
  const results = await Promise.allSettled(files.map(async (file) => {
    const episode = await readJson(file);
    if (episode.id + ".json" !== file) throw new Error("Unexpected chapter ID.");
    attachFieldChallenges({ episodes: [episode] }, challenges);
    validateEpisode(episode);
    if (episode.encounters.some(({ clinical }) => clinical?.mode === "clinical" && !clinical.finalChallenge)) {
      throw new Error("Missing Final Challenge.");
    }
    return episode;
  }));
  const episodes = [...catalog.episodes];
  const unavailable = [];
  for (const [index, result] of results.entries()) {
    if (result.status === "fulfilled") {
      episodes.push(result.value);
      continue;
    }
    const slot = catalog.campaign.find((item) => item.episodeId + ".json" === files[index]);
    if (!slot) throw result.reason;
    unavailable.push(slot.slot);
    Object.assign(slot, { status: "coming-soon", episodeId: null, unavailable: true });
  }
  if (unavailable.length && !episodes.length) {
    throw new Error("The chapters or their Final Challenges could not load. Your saved progress is unchanged.");
  }
  return { ...catalog, episodes, unavailable };
}
