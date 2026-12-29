export const CHAPTER_IDS = Object.freeze(Array.from({ length: 7 }, (_, index) => "week-0" + (index + 1)));

export const DEFAULT_CHAPTER_RELEASE = Object.freeze(
  Object.fromEntries(CHAPTER_IDS.map((id, index) => [id, index === 0])),
);

export function parseChapterRelease(settings) {
  if (!settings || typeof settings !== "object" || Object.keys(settings).length !== CHAPTER_IDS.length ||
      !CHAPTER_IDS.every((id) => Object.hasOwn(settings, id) && typeof settings[id] === "boolean")) {
    throw new Error("Expected seven chapter release flags with boolean values.");
  }
  return settings;
}

export async function loadChapterRelease(url, fetcher = fetch) {
  try {
    const fresh = new URL(url);
    fresh.searchParams.set("v", String(Date.now()));
    const response = await fetcher(fresh, { cache: "no-store" });
    if (!response.ok) return null;
    return parseChapterRelease(await response.json());
  } catch {
    return null;
  }
}

export function requestedChapter(url) {
  const id = new URL(url).searchParams.get("chapter");
  return CHAPTER_IDS.includes(id) ? id : null;
}

export function chapterLink(url, id) {
  if (!CHAPTER_IDS.includes(id)) throw new Error("Unknown chapter.");
  const link = new URL(url);
  link.search = "";
  link.hash = "";
  link.searchParams.set("chapter", id);
  return link.href;
}
