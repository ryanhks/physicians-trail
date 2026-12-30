import { append, button, element } from "./ui.js";
import { GameEngine, validateEpisode } from "./engine.js?v=3f";
import { GameRenderer } from "./renderer.js?v=analytics3";
import { createAnalytics, loadAnalyticsConfig } from "./analytics.js?v=3";
import { createStorage, STORAGE_KEY } from "./storage.js?v=playtest";
import { loadPracticeCampaign } from "./content.js";
import { loadChapterRelease, requestedChapter } from "./chapter-release.js";
import { GameAudio, loadAudioManifest } from "./audio.js";
import { dispatchWithAudio } from "./audio-cues.js";
import { loadRankedConfig, RankedClient } from "./ranked-client.js";
import { RankedDesk } from "./ranked-ui.js";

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
    case "PRACTICE_CHALLENGE":
      return action.kind === "lock" ? "Challenge answer locked." : "Encounter complete.";
    case "CLINICAL":
      if (action.kind === "submit") {
        return engine.clinicalProgress()?.review[action.id]?.correct ? "Correct. Explanation available." : "Review the feedback and try again.";
      }
      if (action.kind === "investigate") return "Investigation recorded in the field notebook.";
      if (action.kind === "stage-observation") return "Observation recorded. You can now give an optional handoff.";
      if (action.kind === "observe-smear") return "Observation recorded. Dr. Horio’s walkthrough is ready.";
      if (action.kind === "start-mastery") return "Mastery Check started.";
      if (action.kind === "complete") return "Encounter complete.";
      return "";
    default:
      return "Game updated.";
  }
}

async function start() {
  const currentUrl = new URL(window.location.href);
  const requestedPlaytest = currentUrl.searchParams.get("playtest");
  const playtest = /^[a-z0-9-]{1,40}$/.test(requestedPlaytest ?? "") ? requestedPlaytest : null;
  // Start the request early. Neither a slow config nor a stalled body should block play.
  const rankedReady = playtest ? null : loadRankedConfig(new URL("../ranked-config.json", import.meta.url));
  let renderer;
  let analytics = null;
  let resetWhileLoading = false;
  void Promise.all([loadAnalyticsConfig(currentUrl), rankedReady]).then(([config, ranked]) => {
    analytics = createAnalytics(currentUrl, ranked, config);
    if (!analytics) return;
    if (resetWhileLoading) analytics.choose(false);
    renderer?.attachAnalytics(analytics);
  });

  const content = loadPracticeCampaign(async (file) => {
    const response = await fetch(new URL("../content/" + file, import.meta.url), { cache: "no-store" });
    if (!response.ok) throw new Error("Couldn’t open " + file + " (" + response.status + ").");
    try {
      return await response.json();
    } catch {
      throw new Error("Invalid JSON in " + file + ".");
    }
  }, validateEpisode);
  const [bundle, chapterRelease, rankedProject] = await Promise.all([
    content, loadChapterRelease(new URL("../chapter-release.json", import.meta.url)),
    rankedReady,
  ]);
  if (!chapterRelease) throw new Error("Chapter availability could not load. Your saved progress is unchanged.");
  const storage = createStorage(undefined, playtest ? STORAGE_KEY + ":playtest:" + playtest : STORAGE_KEY);
  const loaded = storage.load();
  const engine = new GameEngine(bundle, loaded.value, chapterRelease);
  const recovered = loaded.value && !Array.isArray(loaded.value.achievements) && engine.state.achievements.length
    ? await storage.save({ ...loaded.value, achievements: engine.state.achievements }) : loaded;
  const manifestUrl = new URL("../assets/audio/manifest.json", import.meta.url);
  const audio = new GameAudio(manifestUrl);
  audio.setHidden(document.hidden);
  document.addEventListener("visibilitychange", () => audio.setHidden(document.hidden));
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
        const dialogue = control.hasAttribute("data-reveal-dialogue") || control.dataset.focusKey === "welcome-continue";
        audio.playEffect(dialogue ? "dialogue" : "ui-click");
      }
      if (interaction === click) interaction = null;
    });
  }, { capture: true });

  let conflict;
  function pauseStaleTab() {
    if (conflict) return;
    conflict = element("dialog", "paper game-dialog");
    conflict.setAttribute("aria-labelledby", "save-conflict");
    const title = element("h2", "panel-title", "Progress changed in another tab");
    title.id = "save-conflict";
    append(conflict, title, element("p", "", "Saving has paused here to protect the latest progress. Reload to continue from the saved game."));
    const progress = engine.clinicalProgress();
    const notes = [progress?.differential, progress?.notes].filter(Boolean).join("\n\n");
    if (notes) {
      const copy = element("textarea", "trail-input");
      copy.readOnly = true;
      copy.value = notes;
      copy.rows = 4;
      conflict.append(append(element("label", "", "Copy any notes you want to keep before reloading."), copy));
    }
    const reload = button("Reload saved game", () => location.reload(), { className: "game-button amber-button" });
    conflict.append(reload);
    conflict.addEventListener("cancel", (event) => event.preventDefault());
    root.append(conflict);
    conflict.showModal();
    reload.focus();
  }

  function checkOtherTab() {
    if (storage.changed()) pauseStaleTab();
  }
  window.addEventListener("storage", (event) => {
    if (event.key === storage.key || event.key === null) checkOtherTab();
  });
  window.addEventListener("pageshow", checkOtherTab);

  let resuming = false;
  const handleAction = (action) => {
    if (conflict || storage.changed()) return pauseStaleTab();
    if (action.type === "REQUEST_RESET") {
      const confirmed = globalThis.confirm(
        playtest ? "Clear saved progress for this playtest and return to the title screen?"
          : "Clear saved progress for the regular game and return to the title screen?",
      );
      if (!confirmed) return;
      engine.dispatch({ type: "RESET" });
      return;
    }
    resuming = action.type === "START_EPISODE" && engine.canResumeEpisode(action.episodeId);
    dispatchWithAudio(engine, action, playCue);
  };

  renderer = new GameRenderer(root, handleAction, bundle, audio);
  renderer.analytics = analytics;
  renderer.profileEnabled = true;
  renderer.playtest = Boolean(playtest);
  renderer.rank = new RankedDesk({ renderer, onNickname: (value) => handleAction({ type: "SET_NICKNAME", value }) });
  if (rankedProject) {
    const client = new RankedClient(rankedProject);
    renderer.rank.client = client;
    window.addEventListener("storage", (event) => {
      if (event.key !== client.key && event.key !== null) return;
      let oldId;
      try { oldId = JSON.parse(event.oldValue)?.id; } catch { /* A corrupt session has no account. */ }
      if (event.key === null || oldId !== client.savedSession()?.id) renderer.rank.clearAccount();
    });
  }
  audio.onPreferencesChanged = () => renderer.syncAudioControls();
  void loadAudioManifest(manifestUrl).then((manifest) => audio.configure(manifest));
  if (bundle.unavailable.length) {
    renderer.chapterReleaseWarning = "Temporarily unavailable · Week " + bundle.unavailable.join(", ") +
      ". Other chapters are still playable.";
  }
  if (!recovered.ok) renderer.setStorageWarning(recovered.error);

  engine.subscribe((state, action) => {
    if (action.type === "RESET" && !analytics) resetWhileLoading = true;
    analytics?.transition(action.type, action.kind, state.currentEpisodeId, state.encounterIndex,
      state.screen, resuming, action.kind === "tab" ? action.id : undefined);
    const pending = action.type === "RESET" ? storage.clear() : storage.save(state);
    pending.then((saved) => {
      if (saved.conflict) return pauseStaleTab();
      renderer.setStorageWarning(saved.error);
      if (!saved.ok) {
        renderer.live.textContent = saved.error;
        const main = root.querySelector("main");
        if (!main.querySelector(".save-error")) main.prepend(element("p", "storage-warning save-error", saved.error));
      }
    });
    if (action.type === "CLINICAL" && action.kind === "edit-chart") {
      // The notebook modal and the handoff share one live field. Keep the
      // active textarea mounted to preserve caret position and input composition.
      if (action.field === "differential") {
        const draft = engine.clinicalProgress().differential;
        for (const field of root.querySelectorAll('[data-chart-field="differential"]')) {
          if (field.value !== draft) field.value = draft;
        }
        const save = root.querySelector('[data-focus-key="save-handoff"]');
        if (save) save.disabled = !draft.trim();
      }
      return;
    }
    renderer.setNotice(noticeFor(action, state, engine));
    renderer.render(state, engine, action);
  });

  renderer.detour = "title";
  renderer.setNotice(loaded.value ? "Saved local progress restored." : "The Physician’s Trail is ready.");
  renderer.render(engine.state, engine);
  if (recovered.conflict) return pauseStaleTab();
  if (renderer.rank.client?.savedSession()) void renderer.rank.perform(() => renderer.rank.refreshAccount());
  const chapter = requestedChapter(currentUrl);
  if (chapter) {
    if (engine.canOpenEpisode(chapter)) {
      currentUrl.searchParams.delete("chapter");
      window.history.replaceState(window.history.state, "", currentUrl);
      if (engine.state.currentEpisodeId !== chapter || engine.state.screen !== "end") {
        renderer.openEpisode(chapter);
      } else {
        const report = () => renderer.show("end");
        if (renderer.needsWelcome) renderer.showWelcome(report);
        else report();
      }
    } else {
      if (engine.state.nickname) renderer.openMap();
    }
  }

  document.addEventListener("keydown", (event) => {
    if (conflict || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    const markerToggle = target instanceof Element && target.closest(".image-workstation input[type=checkbox]");
    if (target instanceof Element && target.closest("input, textarea, select, [contenteditable]") &&
        !(markerToggle && /^[1-9]$/.test(event.key))) return;
    const shortcuts = root.querySelector(".workstation-fullscreen[open]") ?? root.querySelector("dialog[open]") ?? root;

    if (/^[1-9]$/.test(event.key)) {
      const button = shortcuts.querySelector(`button[data-shortcut="${event.key}"]:not(:disabled)`);
      if (button && !button.closest("details:not([open])")) {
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
