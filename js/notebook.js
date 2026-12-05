export function notebookSections(episode, entries) {
  if (!episode) return [];

  const metadata = new Map();
  for (const encounter of episode.encounters) {
    for (const finding of encounter.findings) {
      metadata.set(`${episode.id}:${encounter.id}:${finding.id}`, {
        category: finding.category || "Other observations",
        encounter: encounter.title,
      });
    }
  }

  // Derive categories from the stable IDs already present in Milestone 1 saves.
  const sections = new Map();
  for (const entry of entries) {
    if (entry.episodeId !== episode.id) continue;
    const details = metadata.get(entry.id);
    const category = details?.category ?? "Other observations";
    if (!sections.has(category)) sections.set(category, []);
    sections.get(category).push({ ...entry, encounter: details?.encounter ?? null });
  }
  return Array.from(sections, ([category, entries]) => ({ category, entries }));
}
