import { artImage, artUrl } from "./art.js";
import { notebookSections } from "./notebook.js";
import { findingKey } from "./state.js";

const TEXT_SCALES = [0.9, 1, 1.1, 1.2];
const ACTIVE_SCREENS = new Set(["encounter", "feedback", "transition"]);

function element(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

function append(parent, ...children) {
  parent.append(...children.filter(Boolean));
  return parent;
}

function button(label, activate, {
  className = "game-button", icon, shortcut, primary = false, disabled = false, focusKey,
} = {}) {
  const control = element("button", className);
  control.type = "button";
  control.disabled = disabled;
  if (focusKey) control.dataset.focusKey = focusKey;
  if (primary) control.dataset.primary = "true";
  const key = Number.isInteger(shortcut) ? element("kbd", "keycap", String(shortcut)) : null;
  if (key) key.setAttribute("aria-hidden", "true");
  if (key && !disabled) {
    control.dataset.shortcut = String(shortcut);
    control.setAttribute("aria-keyshortcuts", String(shortcut));
  }
  append(control, artImage(icon, { className: "ui-icon", eager: true }), key, element("span", "button-label", label));
  control.addEventListener("click", activate);
  return control;
}

function heading(kicker, title, subtitle) {
  const header = element("header", "page-heading");
  const name = element("h1", "page-title", title);
  name.tabIndex = -1;
  name.dataset.screenHeading = "true";
  return append(header, element("p", "eyebrow", kicker), name, subtitle && element("p", "page-subtitle", subtitle));
}

function scene(presentation, dialogue) {
  const section = element("div", "scene");
  if (presentation?.art) {
    const frame = element("figure", "scene-frame");
    append(frame,
      artImage(presentation.art, { className: "scene-art" }),
      element("figcaption", "location-label", presentation.location),
    );
    section.append(frame);
  }

  const panel = element("div", "dialogue-panel");
  panel.style.setProperty("--dialogue-frame", "url(" + JSON.stringify(artUrl("dialogue-frame")) + ")");
  const portrait = artImage(presentation?.portrait, { className: "portrait" });
  const speech = element("div", "speech");
  append(speech,
    presentation?.speaker && element("p", "speaker", presentation.speaker),
    element("p", "dialogue-text", dialogue),
  );
  return append(section, append(panel, portrait, speech));
}

export class GameRenderer {
  constructor(root, onAction, bundle) {
    this.root = root;
    this.onAction = onAction;
    this.campaign = [...bundle.campaign].sort((a, b) => a.slot - b.slot);
    this.detour = null;
    this.selectedWaypoint = null;
    this.notice = "";
    this.storageWarning = null;
    this.frame = null;

    this.live = element("p", "sr-only");
    this.live.setAttribute("role", "status");
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("aria-atomic", "true");

    this.dialog = element("dialog", "paper game-dialog");
    this.dialog.setAttribute("aria-labelledby", "dialog-title");
    this.dialog.addEventListener("close", () => {
      if (!this.dialog.open && this.dialogKind) {
        this.findControl("nav-" + this.dialogKind)?.focus({ preventScroll: true });
        this.dialogKind = null;
      }
    });
  }

  setNotice(message) {
    this.notice = message;
  }

  setStorageWarning(message) {
    this.storageWarning = message;
  }

  get screen() {
    return this.detour ?? this.state.screen;
  }

  get canResume() {
    return ACTIVE_SCREENS.has(this.state.screen);
  }

  findControl(key, scope = this.frame) {
    if (!key) return null;
    return Array.from(scope?.querySelectorAll("[data-focus-key]") ?? []).find(
      (control) => control.dataset.focusKey === key && !control.disabled,
    );
  }

  render(state, engine, action = { type: "INITIAL" }) {
    const focusKey = document.activeElement?.dataset.focusKey;
    const priorScreen = this.root.dataset.screen;
    this.state = state;
    this.engine = engine;

    if (["RESET", "OPEN_CAMPAIGN", "START_EPISODE"].includes(action.type)) this.detour = null;
    if (action.type === "RESET") {
      this.selectedWaypoint = null;
      this.dialogKind = null;
      this.dialog.close();
    }

    document.documentElement.style.fontSize = (state.settings.textScale * 100) + "%";
    const frame = append(element("div", "game-frame"), this.renderNavigation(), this.renderMain(), this.renderFooter());
    if (this.frame) this.frame.replaceWith(frame);
    else this.root.replaceChildren(frame, this.live, this.dialog);
    this.frame = frame;
    this.root.dataset.screen = this.screen;
    this.root.setAttribute("aria-busy", "false");
    if (this.live.textContent !== this.notice) this.live.textContent = this.notice;

    if (this.dialog.open) {
      this.renderDialog();
      const target = this.findControl(focusKey, this.dialog) ??
        this.dialog.querySelector(".scale-control:not(:disabled), [data-focus-key='dialog-close']");
      target?.focus({ preventScroll: true });
    } else if (action.type === "SUBMIT_ANSWER") {
      frame.querySelector("[data-feedback-heading]")?.focus();
    } else if (action.type === "REVEAL_FINDING") {
      const choices = [...frame.querySelectorAll("button[data-shortcut]:not(:disabled)")];
      const logged = frame.querySelector("[data-focus-key='finding-" + action.actionId + "']");
      const following = choices.find((choice) => logged?.compareDocumentPosition(choice) & Node.DOCUMENT_POSITION_FOLLOWING);
      (following ?? choices[0])?.focus({ preventScroll: true });
    } else if (action.type === "RETRY") {
      frame.querySelector("button[data-shortcut]:not(:disabled)")?.focus();
    } else if ((priorScreen && priorScreen !== this.screen) || action.type === "NAVIGATE") {
      frame.querySelector("[data-screen-heading]")?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else {
      (this.findControl(focusKey) ?? (action.type === "SELECT_WAYPOINT" ? this.findControl("stop-" + this.selectedWaypoint) : null))
        ?.focus({ preventScroll: true });
    }
  }

  show(view) {
    this.detour = view === this.state.screen ? null : view;
    this.render(this.state, this.engine, { type: "NAVIGATE" });
  }

  openMap() {
    if (this.state.screen === "title" || this.state.screen === "end") {
      this.onAction({ type: "OPEN_CAMPAIGN" });
    } else {
      this.show("campaign");
    }
  }

  visit(slot) {
    if (slot.status === "available") {
      if (this.canResume && this.state.currentEpisodeId === slot.episodeId) {
        this.show(this.state.screen);
      } else {
        this.onAction({ type: "START_EPISODE", episodeId: slot.episodeId });
      }
      return;
    }

    this.selectedWaypoint = slot.slot;
    this.setNotice(slot.title + " is coming soon.");
    this.render(this.state, this.engine, { type: "SELECT_WAYPOINT" });
  }

  renderNavigation() {
    const bar = element("header", "masthead");
    const header = element("div", "masthead-inner");
    const home = button("The Physician’s Trail", () => this.show("title"), {
      className: "brand-button", icon: "home", focusKey: "nav-home",
    });
    home.setAttribute("aria-label", "The Physician’s Trail, main menu");
    if (this.screen === "title") home.setAttribute("aria-current", "page");

    const nav = element("nav", "nav-buttons");
    nav.setAttribute("aria-label", "Game navigation");
    const map = button("Island map", () => this.openMap(), { className: "nav-button", icon: "map", focusKey: "nav-map" });
    if (this.screen === "campaign") map.setAttribute("aria-current", "page");
    append(nav, map);
    for (const [name, label] of [["notebook", "Notebook"], ["settings", "Settings"]]) {
      const control = button(label, () => this.openDialog(name), { className: "nav-button", icon: name, focusKey: "nav-" + name });
      control.setAttribute("aria-haspopup", "dialog");
      nav.append(control);
    }
    return append(bar, append(header, home, nav));
  }

  renderMain() {
    const main = element("main", "game-main");
    main.id = "game-main";
    main.tabIndex = -1;
    if (this.storageWarning) main.append(element("p", "storage-warning", this.storageWarning));

    switch (this.screen) {
      case "campaign":
        return append(main, this.renderCampaign());
      case "encounter":
      case "feedback":
        return append(main, this.renderEncounter());
      case "transition":
        return append(main, this.renderTransition());
      case "end":
        return append(main, this.renderEnd());
      default:
        return append(main, this.renderTitle());
    }
  }

  renderTitle() {
    const stage = element("section", "title-stage");
    const image = artImage("title-screen", { className: "title-art", eager: true });
    image.fetchPriority = "high";
    const plaque = element("div", "title-plaque");
    append(plaque,
      heading("A Hawaiʻi field adventure", "The Physician’s Trail",
        "Follow the island trail, gather clues, and solve two field puzzles."),
      element("p", "demo-label", "Synthetic demo · Nonclinical"),
    );
    const controls = element("div", "title-controls");
    if (this.canResume) {
      controls.append(button("Resume demo", () => this.show(this.state.screen), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    }
    controls.append(button("Open island map", () => this.openMap(), {
      className: this.canResume ? "game-button quiet-button" : "game-button amber-button",
      shortcut: this.canResume ? 2 : 1, primary: !this.canResume,
    }));
    return append(stage, image, append(plaque, controls));
  }

  renderCampaign() {
    const page = element("section", "map-screen");
    append(page, heading("Campaign", "Island map", this.canResume
      ? "Visit the ridge relay to resume your demo."
      : "Visit the ridge relay to play the two-encounter demo."));
    const layout = element("div", "map-layout");
    const board = element("div", "map-board");
    append(board, artImage("island-map", {
      className: "map-art", alt: "Illustrated map of a fictional tropical island with a clinic, a waterfall, and a harbor.", eager: true,
    }));
    const waypoints = element("aside", "paper waypoints");
    const title = element("h2", "panel-title", "Waypoints");
    title.id = "waypoint-heading";
    waypoints.setAttribute("aria-labelledby", title.id);
    const list = element("ol", "waypoint-list");

    for (const slot of this.campaign) {
      const available = slot.status === "available";
      const complete = available && this.state.completedEpisodes.includes(slot.episodeId);
      const resume = this.canResume && this.state.currentEpisodeId === slot.episodeId;
      const status = resume ? "Resume demo" : complete ? "Completed · Replay" : available ? "Play demo" : "Coming soon";
      const selected = this.selectedWaypoint === slot.slot;
      const activate = () => this.visit(slot);

      if (slot.position) {
        const marker = button(String(slot.slot), activate, {
          className: "map-marker" + (selected ? " is-selected" : ""),
          icon: complete ? "map-marker-complete" : available ? "map-marker" : "map-marker-locked",
          focusKey: "marker-" + slot.slot,
        });
        marker.style.left = slot.position.x + "%";
        marker.style.top = slot.position.y + "%";
        marker.dataset.markerState = complete ? "complete" : available ? "available" : "locked";
        marker.tabIndex = -1; // The equivalent list below is the keyboard route.
        marker.setAttribute("aria-label", "Waypoint " + slot.slot + ", " + slot.title + ", " + status);
        marker.title = slot.title + " · " + status;
        if (selected) marker.setAttribute("aria-current", "location");
        board.append(marker);
      }

      const stop = button(slot.title, activate, {
        className: "waypoint-button" + (available ? " is-available" : "") + (selected ? " is-selected" : ""),
        shortcut: slot.slot, primary: available, focusKey: "stop-" + slot.slot,
      });
      stop.append(element("span", "waypoint-status", status));
      if (selected) stop.setAttribute("aria-current", "location");
      list.append(append(element("li"), stop));
    }

    const selection = this.campaign.find((slot) => slot.slot === this.selectedWaypoint);
    append(waypoints, title, list, element("p", "map-note",
      selection ? selection.title + " will open in a future episode." : "A fictional island trail in Hawaiʻi.",
    ));
    return append(page, append(layout, board, waypoints));
  }

  renderNotebook(titleTag = "h2") {
    const notebook = element("section", titleTag === "h2" ? "paper notebook" : "notebook-dialog-body");
    const title = element(titleTag, "panel-title", "Field notebook");
    title.id = titleTag === "h2" ? "notebook-heading" : "dialog-title";
    notebook.setAttribute("aria-labelledby", title.id);
    const episode = this.engine.currentEpisode();
    const sections = notebookSections(episode, this.state.notebook);
    const count = sections.reduce((sum, group) => sum + group.entries.length, 0);
    append(notebook, append(element("div", "notebook-heading"), title, element("span", "note-count", String(count))));

    if (!count) {
      return append(notebook, append(element("div", "notebook-empty"),
        artImage("notebook-panel", { className: "notebook-art" }),
        element("p", "", "Explore a scene to add observations here."),
      ));
    }

    const body = element("div", "notebook-body");
    if (titleTag === "h2") {
      body.tabIndex = 0;
      body.setAttribute("role", "region");
      body.setAttribute("aria-label", "Categorized observations");
    }
    for (const group of sections) {
      const category = element("section", "note-group");
      append(category, element(titleTag === "h2" ? "h3" : "h2", "note-category", group.category));
      const list = element("ul", "note-list");
      for (const entry of group.entries) {
        const note = append(element("li", "note"),
          element("p", "note-title", entry.heading),
          element("p", "note-text", entry.text),
        );
        if (entry.encounter) note.append(element("p", "note-source", entry.encounter));
        list.append(note);
      }
      body.append(append(category, list));
    }
    return append(notebook, body);
  }

  renderEncounter() {
    const state = this.state;
    const episode = this.engine.currentEpisode();
    const encounter = this.engine.currentEncounter();
    const page = element("section", "encounter-screen");
    if (!episode || !encounter) return page;
    append(page, heading(
      "Synthetic demo · Encounter " + (state.encounterIndex + 1) + " of " + episode.encounters.length,
      encounter.title,
    ));
    const layout = element("div", "encounter-layout");
    const controls = element("div", "paper encounter-controls");
    const explore = element("section", "explore");
    const actions = element("ul", "choice-list");
    encounter.actions.forEach((action, index) => {
      const revealed = Boolean(state.revealedFindings[findingKey(encounter.id, action.findingId)]);
      const choice = button(action.label, () => this.onAction({ type: "REVEAL_FINDING", actionId: action.id }), {
        className: "choice-button" + (revealed ? " is-logged" : ""),
        shortcut: index + 1, disabled: revealed || state.screen === "feedback",
        focusKey: "finding-" + action.id,
      });
      if (revealed) choice.append(element("span", "choice-state", "Logged"));
      actions.append(append(element("li"), choice));
    });
    append(explore, element("h2", "panel-title", "Explore"), actions);

    const challenge = encounter.challenges[0];
    const answer = element("section", "answer");
    append(answer, element("h2", "panel-title", "Make your choice"), element("p", "question", challenge.prompt));
    if (state.screen === "feedback") {
      answer.append(this.renderFeedback());
    } else {
      const options = element("ul", "choice-list");
      challenge.options.forEach((option, index) => {
        const choice = button(option.label, () => this.onAction({
          type: "SUBMIT_ANSWER", challengeId: challenge.id, optionId: option.id,
        }), { className: "choice-button answer-button", shortcut: encounter.actions.length + index + 1 });
        options.append(append(element("li"), choice));
      });
      answer.append(options);
      if (challenge.hint) answer.append(append(element("details", "hint"),
        element("summary", "", "Hint"), element("p", "", challenge.hint),
      ));
    }
    append(controls, explore, answer);
    return append(page, append(layout,
      scene(encounter.scene, encounter.dialogue ?? encounter.vignette), controls, this.renderNotebook(),
    ));
  }

  renderFeedback() {
    const correct = this.state.feedback?.correct === true;
    const panel = element("div", "feedback " + (correct ? "is-correct" : "is-incorrect"));
    const result = element("h3", "", correct ? "Signal confirmed" : "Try again");
    result.tabIndex = -1;
    result.dataset.feedbackHeading = "true";
    return append(panel,
      result,
      element("p", "", this.state.feedback?.message ?? "Review your observations and try again."),
      button(correct ? "Continue" : "Review and retry", () => this.onAction({ type: correct ? "CONTINUE" : "RETRY" }), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }),
    );
  }

  renderTransition() {
    const episode = this.engine.currentEpisode();
    const next = this.engine.currentEncounter();
    const page = element("section", "interlude");
    const controls = element("div", "paper interlude-controls");
    append(controls, element("h2", "panel-title", "Next stop"), element("p", "", next?.scene?.location ?? next?.title),
      button("Approach the depot", () => this.onAction({ type: "CONTINUE_TRANSITION" }), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    return append(page, heading("Synthetic demo · On the trail", "The signal carries onward"),
      append(element("div", "interlude-layout"), scene(episode.transitionScene, episode.transition), controls));
  }

  renderEnd() {
    const episode = this.engine.currentEpisode();
    const page = element("section", "interlude");
    const controls = element("div", "paper interlude-controls");
    const stats = element("dl", "trail-stats");
    const attempts = Object.values(this.state.attempts).reduce((sum, count) => sum + (Number(count) || 0), 0);
    const notes = this.state.notebook.filter((entry) => entry.episodeId === episode.id).length;
    for (const [name, value] of [["Encounters cleared", episode.encounters.length], ["Answer attempts", attempts], ["Observations logged", notes]]) {
      stats.append(append(element("div"), element("dt", "", name), element("dd", "", String(value))));
    }
    append(controls, element("h2", "panel-title", "Trail report"), stats,
      button("Return to island map", () => this.openMap(), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    return append(page, heading("Synthetic demo · Complete", "The relay route is restored"),
      append(element("div", "interlude-layout"), scene(episode.debriefScene, episode.debrief.summary), controls));
  }

  renderFooter() {
    return append(element("footer", "game-footer"),
      element("span", "", "Number keys to choose · Enter to continue"),
      append(element("span", "save-status"), artImage("save", { className: "ui-icon", eager: true }),
        element("span", "", this.storageWarning ? "Local save unavailable" : "Progress stays on this device")),
    );
  }

  openDialog(kind) {
    this.dialogKind = kind;
    this.renderDialog();
    this.dialog.showModal();
  }

  renderDialog() {
    const close = button("Close", () => this.dialog.close(), {
      className: "game-button close-button", focusKey: "dialog-close",
    });
    close.autofocus = true;

    if (this.dialogKind === "notebook") {
      this.dialog.replaceChildren(this.renderNotebook("h1"), close);
      return;
    }

    const title = element("h2", "panel-title", "Settings");
    title.id = "dialog-title";
    const current = TEXT_SCALES.indexOf(this.state.settings.textScale);
    const scale = (step, label, key) => button(label, () => this.onAction({
      type: "SET_TEXT_SCALE", scale: TEXT_SCALES[current + step],
    }), {
      className: "game-button scale-control", disabled: !TEXT_SCALES[current + step], focusKey: key,
    });
    const textSize = element("p", "text-size", "Text size · " + Math.round(this.state.settings.textScale * 100) + "%");
    const scales = append(element("div", "scale-buttons"),
      scale(-1, "A−", "scale-down"), scale(1, "A+", "scale-up"),
    );
    scales.firstElementChild.setAttribute("aria-label", "Decrease text size");
    scales.lastElementChild.setAttribute("aria-label", "Increase text size");
    this.dialog.replaceChildren(title, textSize, scales, append(element("div", "dialog-actions"),
      button("Reset progress", () => this.onAction({ type: "REQUEST_RESET" }), { className: "game-button reset-button" }),
      close,
    ));
  }

  renderFatal(error) {
    const panel = element("main", "paper fatal-screen");
    panel.id = "game-main";
    panel.tabIndex = -1;
    append(panel,
      heading("Game unavailable", "The trail couldn’t open", "Check the local server or reload the game to try again."),
      element("p", "fatal-message", error instanceof Error ? error.message : "Unknown content error."),
    );
    this.root.replaceChildren(panel);
    this.root.setAttribute("aria-busy", "false");
    panel.focus();
  }
}
