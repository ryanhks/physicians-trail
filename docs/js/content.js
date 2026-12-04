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
