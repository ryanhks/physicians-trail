import { GameEngine } from "./engine.js";
import { GameRenderer } from "./renderer.js";
import { createStorage } from "./storage.js";

const root = document.querySelector("#game");

function noticeFor(action, state) {
  switch (action.type) {
    case "OPEN_CAMPAIGN":
      return "Campaign map opened.";
    case "START_EPISODE":
      return "Synthetic demo started.";
    case "REVEAL_FINDING":
      return "Observation added to the field notebook.";
    case "SUBMIT_ANSWER":
      return state.feedback?.correct ? "Correct answer." : "Incorrect answer. Retry is available.";
    case "RETRY":
      return "Answer options restored.";
    case "CONTINUE":
      return state.screen === "end" ? "Demo complete." : "Encounter complete.";
    case "RESET":
      return "Saved progress cleared.";
    default:
      return "Game updated.";
  }
}

async function start() {
  const response = await fetch("./content/demo.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`Demo content request failed with status ${response.status}.`);
  const bundle = await response.json();
  const storage = createStorage();
  const loaded = storage.load();
  const engine = new GameEngine(bundle, loaded.value);
  let renderer;

  const handleAction = (action) => {
    if (action.type === "REQUEST_RESET") {
      const confirmed = globalThis.confirm(
        "Clear all locally saved trail progress and return to the title screen?",
      );
      if (!confirmed) return;
      const cleared = storage.clear();
      if (!cleared.ok) renderer.setStorageWarning(cleared.error);
      engine.dispatch({ type: "RESET" });
      return;
    }
    engine.dispatch(action);
  };

  renderer = new GameRenderer(root, handleAction, bundle);
  if (!loaded.ok) renderer.setStorageWarning(loaded.error);

  engine.subscribe((state, action) => {
    const saved = storage.save(state);
    renderer.setStorageWarning(saved.ok ? null : saved.error);
    renderer.setNotice(noticeFor(action, state));
    renderer.render(state, engine);
  });

  renderer.setNotice(loaded.value ? "Saved local progress restored." : "Trail terminal ready.");
  renderer.render(engine.state, engine);

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;

    if (/^[1-9]$/.test(event.key)) {
      const button = root.querySelector(`button[data-shortcut="${event.key}"]:not(:disabled)`);
      if (button) {
        event.preventDefault();
        button.click();
      }
      return;
    }

    if (event.key === "Enter" && !(target instanceof HTMLButtonElement) && !(target instanceof HTMLSummaryElement)) {
      const primary = root.querySelector("button[data-primary]:not(:disabled)");
      if (primary) {
        event.preventDefault();
        primary.click();
      }
    }
  });
}

start().catch((error) => {
  const fallbackBundle = { campaign: [] };
  const renderer = new GameRenderer(root, () => {}, fallbackBundle);
  renderer.renderFatal(error);
});
