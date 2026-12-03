import { GameEngine } from "./engine.js";
import { GameRenderer } from "./renderer.js";
import { createStorage } from "./storage.js";
import { loadGameContent } from "./content.js";
import { loadChapterRelease, requestedChapter } from "./chapter-release.js";
import { GameAudio, loadAudioManifest } from "./audio.js";
import { dispatchWithAudio } from "./audio-cues.js";

const root = document.querySelector("#game");

function noticeFor(action, state, engine) {
  switch (action.type) {
    case "OPEN_CAMPAIGN":
      return "Campaign map opened.";
    case "START_EPISODE":
      return "Episode opened.";
    case "CONTINUE_INTRO":
      return "The first patient is ready.";
    case "REVEAL_FINDING":
      return "Logged in the field notebook: " + state.notebook.at(-1).heading + ".";
    case "SUBMIT_ANSWER":
      return state.feedback?.correct ? "Correct answer." : "Incorrect answer. Retry is available.";
    case "RETRY":
      return "Answer options restored.";
    case "CONTINUE":
      return state.screen === "end" ? "Demo complete." : "Encounter complete.";
    case "RESET":
      return "Saved progress cleared.";
    case "SET_TEXT_SCALE":
      return "Text size " + Math.round(state.settings.textScale * 100) + " percent.";
    case "SET_TYPEWRITER":
      return "Dialogue animation " + (state.settings.typewriter ? "enabled." : "disabled.");
    case "CLINICAL":
      if (action.kind === "submit") {
        return engine.clinicalProgress()?.review[action.id]?.correct ? "Correct. Explanation available." : "Review the feedback and try again.";
      }
      if (action.kind === "investigate") return "Investigation recorded in the field notebook.";
      if (action.kind === "complete") return "Encounter complete.";
      return "";
    default:
      return "Game updated.";
  }
}

async function start() {
  const content = loadGameContent(async (file) => {
    const response = await fetch(new URL("../content/" + file, import.meta.url), { cache: "no-store" });
    if (!response.ok) throw new Error("Couldn’t open " + file + " (" + response.status + ").");
    try {
      return await response.json();
    } catch {
      throw new Error("Invalid JSON in " + file + ".");
    }
  });
  const [bundle, chapterRelease] = await Promise.all([
    content, loadChapterRelease(new URL("../chapter-release.json", import.meta.url)),
  ]);
  const storage = createStorage();
  const loaded = storage.load();
  const engine = new GameEngine(bundle, loaded.value, chapterRelease);
  const manifestUrl = new URL("../assets/audio/manifest.json", import.meta.url);
  const audio = new GameAudio(manifestUrl);
  audio.setHidden(document.hidden);
  document.addEventListener("visibilitychange", () => audio.setHidden(document.hidden));
  let renderer;
  let interaction;

  function playCue(cue) {
    if (interaction) interaction.hasCue = true;
    audio.playEffect(cue);
  }

  root.addEventListener("click", (event) => {
    const control = event.target.closest?.("button:not(:disabled), summary");
    if (!control || control.hasAttribute("data-audio-toggle")) return;
    if (event.isTrusted) audio.activate();
    const click = interaction = { hasCue: false };
    queueMicrotask(() => {
      if (!click.hasCue && !event.defaultPrevented) {
        audio.playEffect(control.hasAttribute("data-reveal-dialogue") ? "dialogue" : "ui-click");
      }
      if (interaction === click) interaction = null;
    });
  }, { capture: true });

  const handleAction = (action) => {
    if (action.type === "REQUEST_RESET") {
      const confirmed = globalThis.confirm(
        "Clear all locally saved trail progress and return to the title screen?",
      );
      if (!confirmed) return;
      engine.dispatch({ type: "RESET" });
      return;
    }
    dispatchWithAudio(engine, action, playCue);
  };

  renderer = new GameRenderer(root, handleAction, bundle, audio);
  audio.onPreferencesChanged = () => renderer.syncAudioControls();
  void loadAudioManifest(manifestUrl).then((manifest) => audio.configure(manifest));
  if (!chapterRelease) renderer.chapterReleaseWarning = "Chapter releases could not be loaded. Reload to try again.";
  if (!loaded.ok) renderer.setStorageWarning(loaded.error);

  engine.subscribe((state, action) => {
    const saved = action.type === "RESET" ? storage.clear() : storage.save(state);
    renderer.setStorageWarning(saved.ok ? null : saved.error);
    if (action.type === "CLINICAL" && action.kind === "edit-chart") return;
    renderer.setNotice(action.type === "RESET" && !saved.ok ? saved.error : noticeFor(action, state, engine));
    renderer.render(state, engine, action);
  });

  renderer.setNotice(loaded.value ? "Saved local progress restored." : "The Physician’s Trail is ready.");
  renderer.render(engine.state, engine);
  const currentUrl = new URL(window.location.href);
  const chapter = requestedChapter(currentUrl);
  if (chapter) {
    currentUrl.searchParams.delete("chapter");
    window.history.replaceState(window.history.state, "", currentUrl);
    if (engine.canOpenEpisode(chapter)) {
      if (engine.state.currentEpisodeId !== chapter || engine.state.screen !== "end") {
        engine.dispatch({ type: "START_EPISODE", episodeId: chapter });
      }
    } else {
      engine.dispatch({ type: "OPEN_CAMPAIGN" });
    }
  }

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]")) return;
    const shortcuts = root.querySelector("dialog[open]") ?? root;

    if (/^[1-9]$/.test(event.key)) {
      const button = shortcuts.querySelector(`button[data-shortcut="${event.key}"]:not(:disabled)`);
      if (button) {
        event.preventDefault();
        if (event.isTrusted) audio.activate();
        button.click();
      }
      return;
    }

    if (event.key === "Enter" && !(target instanceof Element && target.closest("button, summary, a"))) {
      const primary = shortcuts.querySelector("[data-reveal-dialogue]:not([hidden])") ??
        shortcuts.querySelector("button[data-primary]:not(:disabled)");
      if (primary) {
        event.preventDefault();
        if (event.isTrusted) audio.activate();
        primary.click();
      }
    }
  });
}

start().catch((error) => {
  const fallbackBundle = { campaign: [], episodes: [] };
  const renderer = new GameRenderer(root, () => {}, fallbackBundle);
  renderer.renderFatal(error);
});
