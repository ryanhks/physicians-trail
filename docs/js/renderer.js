import { artImage } from "./art.js";
import { notebookSections } from "./notebook.js";
import { findingKey } from "./state.js";
import { append, button, distractorDetails, element, heading, mentorHint, multilineText, scene } from "./ui.js";
import { clinicalChart, clinicalEncounter, codexPanel } from "./clinical-ui.js";
import { availableSpecimens, chartFindings, labResults, scoreSummary } from "./clinical-engine.js";
import { missedQuestions, missedReview } from "./missed-review.js";
import { learningWeeks } from "./evaluation.js";
import { learningPanel } from "./learning-ui.js";
import { episodeReview } from "./clinical-review.js";
import { achievementList, episodeAchievements, finaleScreen, practiceChallenge, welcomeScreen } from "./milestone-ui.js";
import { chapterLink, CHAPTER_IDS } from "./chapter-release.js";

const TEXT_SCALES = [0.9, 1, 1.1, 1.2];
const ANALYTICS_SCREENS = new Set(["title", "welcome", "campaign"]);
const ACTIVE_SCREENS = new Set(["intro", "encounter", "feedback", "transition", "final-challenge"]);
const QUESTION_ADVANCES = new Set(["teaching-answer", "teaching-next", "mastery-next"]);

function chapterLinks(slots, currentId) {
  if (!slots.length) return null;
  const picker = element("select");
  picker.setAttribute("aria-label", "Week to share");
  for (const slot of slots) {
    const option = element("option", "", "Week " + slot.slot + " · " + slot.title);
    option.value = slot.episodeId;
    option.selected = slot.episodeId === currentId;
    picker.append(option);
  }
  const link = element("input");
  link.type = "url";
  link.readOnly = true;
  link.setAttribute("aria-label", "Chapter link");
  link.addEventListener("focus", () => link.select());
  const status = element("span");
  status.setAttribute("role", "status");
  function update() {
    link.value = chapterLink(window.location.href, picker.value);
    status.textContent = "";
  }
  picker.addEventListener("change", update);
  update();
  const copy = button("Copy link", async () => {
    const url = link.value;
    try {
      await navigator.clipboard.writeText(url);
      if (link.value === url) status.textContent = "Week " + slots[picker.selectedIndex].slot + " link copied.";
    } catch {
      if (link.value !== url) return;
      link.focus();
      link.select();
      status.textContent = "Use your device’s Copy command for the selected link.";
    }
  });
  return append(element("details", "hint chapter-links"), element("summary", "", "Share a weekly chapter"),
    append(element("div"), picker, link, copy, status));
}

export class GameRenderer {
  constructor(root, onAction, bundle, audio) {
    this.root = root;
    this.onAction = onAction;
    this.audio = audio;
    this.campaign = [...bundle.campaign].sort((a, b) => a.slot - b.slot);
    this.clinicalEpisodeIds = new Set(bundle.episodes
      .filter((episode) => episode.encounters.every((encounter) => encounter.clinical?.mode === "clinical"))
      .map(({ id }) => id));
    this.detour = null;
    this.selectedWaypoint = null;
    this.notice = "";
    this.storageWarning = null;
    this.frame = null;
    this.spoken = new Set();
    this.chartSections = new Map();

    this.live = element("p", "sr-only");
    this.live.setAttribute("role", "status");
    this.live.setAttribute("aria-live", "polite");
    this.live.setAttribute("aria-atomic", "true");

    this.dialog = element("dialog", "paper game-dialog");
    this.dialog.setAttribute("aria-labelledby", "dialog-title");
    this.dialog.addEventListener("close", () => {
      if (!this.dialog.open && this.dialogKind) {
        const kind = this.dialogKind;
        this.dialogKind = null;
        if (kind === "missed" || kind === "learning") {
          this.reviewPanel = null;
          this.dialog.replaceChildren();
        }
        if (kind.startsWith("ranked")) this.refreshRankedView();
        const key = kind === "ranked-case" ? "ranked-assessment"
          : kind.startsWith("ranked") ? "nav-ranked-account" : "nav-" + kind;
        const opener = kind.startsWith("ranked") ? null : this.dialogOpener;
        const target = opener && this.frame?.contains(opener) ? opener : this.findControl(opener?.dataset.focusKey);
        this.focusControl(target ?? this.findControl(key) ?? this.findControl("nav-ranked-account"));
        this.dialogOpener = null;
      }
    });

    this.root.addEventListener("pointerdown", (event) => {
      if (this.navigation && !this.navigation.bar.contains(event.target)) this.navigation.show(false);
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || this.navigation?.panel.hidden !== false ||
          this.root.querySelector("dialog[open]")) return;
      event.preventDefault();
      this.navigation.show(false, { returnFocus: true });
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

  get needsWelcome() {
    return this.profileEnabled && (!this.state.nickname || !this.state.welcomeComplete);
  }

  get canResume() {
    return ACTIVE_SCREENS.has(this.state.screen) && this.engine.canResumeEpisode(this.state.currentEpisodeId);
  }

  get campaignComplete() {
    return CHAPTER_IDS.every((id) => this.clinicalEpisodeIds.has(id) && this.state.completedEpisodes.includes(id));
  }

  findControl(key, scope = this.frame) {
    if (!key) return null;
    return Array.from(scope?.querySelectorAll("[data-focus-key]") ?? []).find(
      (control) => control.dataset.focusKey === key && !control.disabled,
    );
  }

  focusControl(control) {
    if (this.navigation?.panel.contains(control)) this.navigation.show(true);
    control?.focus({ preventScroll: true });
  }

  focusEvidence(target, block = "center") {
    if (!target) return;
    target.focus({ preventScroll: true });
    const rect = target.getBoundingClientRect();
    if (rect.top < (this.navigation?.bar.getBoundingClientRect().bottom ?? 0) || rect.bottom > window.innerHeight) {
      target.scrollIntoView({ block });
    }
  }

  jumpToEvidence(tab, focusKey, resultId) {
    const { config, progress, action } = this.clinicalContext();
    if (progress.tab !== tab) action("tab", { id: tab });
    if (tab === "dialogue" && progress.node !== config.dialogue.start) action("dialogue-topics");
    const primary = this.frame.querySelector(".clinical-primary");
    if (resultId) {
      primary.querySelector(".lab-tables")?.dispatchEvent(new CustomEvent("reveal-result", { detail: resultId }));
      return;
    }
    const target = this.findControl(focusKey, primary) ?? primary.querySelector("[data-teaching-focus], [data-clinical-panel-heading]");
    const detail = target?.closest("details");
    if (detail) detail.open = true;
    target?.classList.add("evidence-target");
    this.focusEvidence(target);
  }

  render(state, engine, action = { type: "INITIAL" }) {
    const focusKey = document.activeElement?.dataset.focusKey;
    const priorScreen = this.root.dataset.screen;
    const masterySubmission = action.kind === "submit" && engine.clinicalProgress()?.tab === "mastery";
    const questionScroll = action.type === "CLINICAL" && (QUESTION_ADVANCES.has(action.kind) || masterySubmission)
      ? window.scrollY : null;
    this.state = state;
    this.engine = engine;

    if (["RESET", "OPEN_CAMPAIGN", "START_EPISODE"].includes(action.type)) this.detour = null;
    if (action.type === "RESET") {
      this.selectedWaypoint = null;
      this.reviewPanel = null;
      this.dialogKind = null;
      this.dialog.close();
      this.spoken.clear();
      this.chartSections.clear();
    }

    document.documentElement.style.fontSize = (state.settings.textScale * 100) + "%";
    const frame = append(element("div", "game-frame"), this.renderNavigation(), this.renderMain(), this.renderFooter());
    if (this.frame) this.frame.replaceWith(frame);
    else this.root.replaceChildren(frame, this.live, this.dialog);
    this.frame = frame;
    this.root.dataset.screen = this.screen;
    this.audio?.setScreen(this.screen === "finale" ? "end" : this.screen);
    this.syncAudioControls();
    this.root.setAttribute("aria-busy", "false");
    if (this.live.textContent !== this.notice) this.live.textContent = this.notice;

    if (this.dialog.open) {
      this.renderDialog();
      const target = this.findControl(focusKey, this.dialog) ??
        this.dialog.querySelector(".scale-control:not(:disabled), [data-focus-key='dialog-close']");
      target?.focus({ preventScroll: true });
    } else if (this.screen === "welcome") {
      (frame.querySelector("[data-welcome-nickname]") ?? frame.querySelector("[data-dialogue-focus]"))?.focus({ preventScroll: true });
    } else if (action.type === "PRACTICE_CHALLENGE" && action.kind === "lock") {
      frame.querySelector("[data-final-feedback]")?.focus();
    } else if (action.type === "SUBMIT_ANSWER") {
      frame.querySelector("[data-feedback-heading]")?.focus();
    } else if (questionScroll !== null) {
      const target = frame.querySelector(masterySubmission ? "[data-clinical-feedback]" : "[data-question-focus]");
      target?.focus({ preventScroll: true });
      if (window.scrollY !== questionScroll) window.scrollTo(window.scrollX, questionScroll);
      if (target) {
        const bounds = target.getBoundingClientRect();
        const menuBottom = this.navigation?.bar.getBoundingClientRect().bottom ?? 0;
        if (bounds.top < menuBottom || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: "start" });
      }
    } else if (action.type === "CLINICAL" && action.kind === "stage-observation") {
      this.focusEvidence(frame.querySelector("#handoff-heading"), "start");
    } else if (action.type === "CLINICAL" && action.kind === "submit") {
      frame.querySelector("[data-clinical-feedback]")?.focus();
    } else if (action.type === "CLINICAL" &&
      ["observe-smear", "start-teaching", "teaching-review", "start-mastery"].includes(action.kind)) {
      frame.querySelector("[data-teaching-focus]")?.focus();
    } else if (action.type === "CLINICAL" && action.kind.startsWith("dialogue-")) {
      this.focusEvidence(frame.querySelector("[data-dialogue-focus]"), "start");
    } else if (action.type === "CLINICAL" && action.kind === "investigate") {
      const result = [...frame.querySelectorAll("[data-investigation-result]")].find((node) => node.dataset.investigationResult === action.id);
      const closed = result?.closest("details:not([open])");
      const target = closed ? frame.querySelector(".lab-orders summary, [data-teaching-focus], [data-clinical-panel-heading]") : result;
      this.focusEvidence(target ?? frame.querySelector("[data-clinical-panel-heading]"), "start");
    } else if (action.type === "CLINICAL" && action.kind === "open-specimen") {
      frame.querySelector("[data-clinical-panel-heading]")?.focus();
    } else if (action.type === "REVEAL_FINDING") {
      const choices = [...frame.querySelectorAll("button[data-shortcut]:not(:disabled)")];
      const logged = frame.querySelector("[data-focus-key='finding-" + action.actionId + "']");
      const following = choices.find((choice) => logged?.compareDocumentPosition(choice) & Node.DOCUMENT_POSITION_FOLLOWING);
      (following ?? choices[0])?.focus({ preventScroll: true });
    } else if (action.type === "RETRY") {
      frame.querySelector("button[data-shortcut]:not(:disabled)")?.focus();
    } else if ((priorScreen && priorScreen !== this.screen) || action.type === "NAVIGATE") {
      const dialogue = this.screen === "finale" && frame.querySelector("[data-dialogue-focus]");
      (dialogue || frame.querySelector("[data-screen-heading]"))?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } else {
      this.focusControl(this.findControl(focusKey) ??
        (action.type === "SELECT_WAYPOINT" ? this.findControl("stop-" + this.selectedWaypoint) : null));
    }
  }

  show(view) {
    if (this.canResume && view === this.state.screen && this.detour) {
      this.analytics?.resume(this.state.currentEpisodeId);
    }
    this.detour = view === this.state.screen ? null : view;
    this.render(this.state, this.engine, { type: "NAVIGATE" });
  }

  openMap() {
    if (this.needsWelcome) {
      this.showWelcome(this.state.screen === "title" ? null : () => this.openMap());
      return;
    }
    if (this.state.screen === "title" || this.state.screen === "end") {
      this.onAction({ type: "OPEN_CAMPAIGN" });
    } else {
      this.show("campaign");
    }
  }

  visit(slot) {
    if (slot.unavailable) {
      window.location.reload();
      return;
    }
    if (this.engine.canOpenEpisode(slot.episodeId)) {
      this.openEpisode(slot.episodeId);
      return;
    }

    this.selectedWaypoint = slot.slot;
    this.setNotice(slot.title + " is coming soon.");
    this.render(this.state, this.engine, { type: "SELECT_WAYPOINT" });
  }

  openEpisode(id) {
    if (this.needsWelcome) {
      this.showWelcome(() => this.openEpisode(id));
      return;
    }
    if (this.canResume && this.state.currentEpisodeId === id) {
      this.show(this.state.screen);
    } else {
      this.onAction({ type: "START_EPISODE", episodeId: id });
    }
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
    const map = button("Island Map", () => this.openMap(), { className: "nav-button", icon: "map", focusKey: "nav-map" });
    if (this.screen === "campaign") map.setAttribute("aria-current", "page");
    append(nav, map);
    for (const [name, label] of [["notebook", "Notebook"], ["codex", "Codex"], ["settings", "Settings"]]) {
      const control = button(label, () => this.openDialog(name), { className: "nav-button", icon: name, focusKey: "nav-" + name });
      control.setAttribute("aria-haspopup", "dialog");
      nav.append(control);
    }
    if (this.profileEnabled) {
      const badges = button("Achievements", () => this.openDialog("achievements"), {
        className: "nav-button", icon: "achievements", focusKey: "nav-achievements",
      });
      badges.setAttribute("aria-haspopup", "dialog");
      nav.append(badges);
    }
    if (this.rank) nav.append(button("Player Record", () => this.rank.open(), {
      className: "nav-button", icon: "player-record", focusKey: "nav-ranked-account",
    }));
    if (this.audio) nav.append(this.audioToggle("nav-button audio-toggle", "nav-audio", "audio"));

    append(header, home, nav);
    this.navigation = null;
    if (this.screen !== "encounter") return append(bar, header);
    return this.renderNavigationDisclosure(bar, header);
  }

  renderNavigationDisclosure(bar, header) {
    const panel = append(element("div", "masthead-panel"), header);
    panel.id = "game-navigation";
    let hovered = false;
    let pinned = false;

    const toggle = button("Menu", (event) => {
      // A click can keep a mouse-opened menu in view after the pointer leaves.
      pinned = panel.hidden || (hovered && !pinned && event.detail > 0);
      show(pinned);
    }, { className: "masthead-toggle", focusKey: "nav-menu" });
    toggle.setAttribute("aria-controls", panel.id);

    function show(open, { returnFocus = false } = {}) {
      if (!open && returnFocus && panel.contains(document.activeElement)) toggle.focus({ preventScroll: true });
      if (!open) pinned = false;
      panel.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }

    bar.classList.add("masthead-collapsible");
    toggle.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      hovered = true;
      show(true);
    });
    bar.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse") return;
      hovered = false;
      if (!pinned && !bar.contains(document.activeElement) && !this.dialog.open) show(false);
    });
    toggle.addEventListener("focus", () => {
      if (toggle.matches(":focus-visible")) show(true);
    });
    bar.addEventListener("focusout", (event) => {
      if (!hovered && !bar.contains(event.relatedTarget) && !this.dialog.open) show(false);
    });

    show(false);
    this.navigation = { bar, panel, show };
    const row = element("div", "masthead-toggle-row");
    if (this.engine.currentEncounter()?.clinical?.teachingSequence) {
      const shortcuts = element("div", "case-shortcuts");
      const shortcut = (label, key, activate) => button(label, () => {
        show(false);
        activate();
      }, { className: "case-shortcut", focusKey: "quick-" + key });
      const notebook = shortcut("Notebook", "notebook", () => this.openDialog("notebook"));
      notebook.setAttribute("aria-haspopup", "dialog");
      row.append(append(shortcuts, shortcut("Case ↑", "case", () => {
        this.frame.querySelector(".clinical-nav [aria-current]").focus({ preventScroll: true });
        window.scrollTo(0, 0);
      }), shortcut("Checklist", "checklist", () => {
        const list = this.frame.querySelector(".case-checklist");
        list.open = true;
        list.querySelector("summary").focus({ preventScroll: true });
        const nav = this.frame.querySelector(".clinical-nav");
        const anchor = nav.offsetHeight < window.innerHeight / 3 ? nav : list;
        anchor.scrollIntoView({ block: "start" });
      }), notebook));
    }
    return append(bar, append(row, toggle), panel);
  }

  audioToggle(className, focusKey, icon) {
    const control = button("Audio", () => this.audio.toggleMute(), { className, focusKey, icon });
    control.dataset.audioToggle = "";
    const status = element("span", "audio-status");
    status.setAttribute("aria-hidden", "true");
    return append(control, status);
  }

  syncAudioControls() {
    if (!this.audio) return;
    for (const toggle of this.root.querySelectorAll("[data-audio-toggle]")) {
      toggle.setAttribute("aria-pressed", String(!this.audio.muted));
      toggle.querySelector(".audio-status").textContent = this.audio.muted ? "Off" : "On";
    }
    for (const input of this.dialog.querySelectorAll("[data-audio-volume]")) {
      const percent = Math.round(this.audio.volume(input.dataset.audioVolume) * 100);
      input.value = percent;
      input.setAttribute("aria-valuetext", percent + " percent");
      input.nextElementSibling.textContent = percent + "%";
    }
  }

  renderAudioSettings() {
    if (!this.audio) return null;
    const settings = append(element("fieldset", "audio-settings"), element("legend", "text-size", "Audio"),
      this.audioToggle("game-button audio-toggle", "settings-audio"));
    for (const [name, label] of [["musicVolume", "Music volume"], ["effectsVolume", "Sound effects volume"]]) {
      const slider = element("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = "100";
      slider.dataset.audioVolume = name;
      slider.dataset.focusKey = name;
      slider.addEventListener("input", () => this.audio.setVolume(name, Number(slider.value) / 100));
      const value = element("span", "audio-volume-value");
      value.setAttribute("aria-hidden", "true");
      settings.append(append(element("label", "audio-volume"), element("span", "", label), slider, value));
    }
    return settings;
  }

  // A late response must not rebuild the screen, interrupt dialogue or replace a focused input.
  attachAnalytics(analytics) {
    this.analytics = analytics;
    if (ANALYTICS_SCREENS.has(this.screen)) {
      const main = this.frame.querySelector("main");
      const panel = this.analyticsControls();
      if (panel) {
        if (this.screen === "title") main.prepend(panel);
        else main.append(panel);
      }
    }
    if (this.dialog.open && this.dialogKind === "settings") {
      this.dialog.querySelector(".dialog-actions").before(this.analyticsControls(true));
    }
  }

  analyticsControls(settings = false) {
    if (!this.analytics || (!settings && this.analytics.choice !== null)) return null;
    const panel = element("fieldset", settings ? "audio-settings" : "paper analytics-choice");
    const legend = element("legend");
    const actions = element("div", "scale-buttons");
    const status = element("span");
    status.setAttribute("role", "status");
    const update = () => {
      const active = this.analytics.choice === true;
      legend.textContent = "Optional usage analytics · " + (active ? "On" : "Off");
      const choose = (allow) => {
        const saved = this.analytics.choose(allow);
        status.textContent = saved ? "Usage analytics " + (allow ? "on." : "off.")
          : "Analytics paused here. Could not save your choice. Clear site data to remove a previous choice and saved game.";
        if (settings) {
          this.frame.querySelector(".analytics-choice")?.remove();
          update();
          actions.firstElementChild.focus();
        } else {
          panel.replaceChildren(status);
          panel.tabIndex = -1;
          panel.focus({ preventScroll: true });
        }
      };
      actions.replaceChildren(button(active ? "Turn off analytics" : "Allow analytics", () => choose(!active)));
      if (!settings) actions.append(button("No thanks", () => choose(false)));
    };
    update();
    const details = append(element("details", "analytics-details"),
      element("summary", "", "What gets shared?"),
      element("p", "", "PostHog receives a random browser ID, times, week and case milestones, and tool use including missed-question review. It receives your IP address and is set to discard it. We exclude nicknames, notes, handoffs, answers, scores and feedback."),
      element("p", "", "Your choice applies to this browser. Turn analytics off in Settings to stop future sharing. Earlier events remain."));
    details.open = settings;
    return append(panel, legend,
      element("p", "", "Share game milestones and tool use with the course team through PostHog? You can play either way."),
      details,
      actions, status);
  }

  renderMain() {
    const main = element("main", "game-main");
    main.id = "game-main";
    main.tabIndex = -1;
    if (ANALYTICS_SCREENS.has(this.screen)) append(main, this.analyticsControls());
    if (this.storageWarning) main.append(element("p", "storage-warning", this.storageWarning));
    if (this.chapterReleaseWarning) main.append(append(element("div", "storage-warning"),
      element("p", "", this.chapterReleaseWarning), button("Retry loading", () => window.location.reload())));

    switch (this.screen) {
      case "welcome":
        return append(main, welcomeScreen(this.welcomeStep, this.state.nickname, () => this.advanceWelcome(), (value) => {
          this.welcomeStep = 4;
          this.onAction({ type: "SET_NICKNAME", value });
        }, this.state.settings.typewriter === true));
      case "final-challenge":
        return append(main, practiceChallenge(this.engine.currentEncounter().clinical, this.engine.clinicalProgress(),
          this.state.nickname, (kind, answer) => this.onAction({ type: "PRACTICE_CHALLENGE", kind, answer })));
      case "finale":
        return append(main, finaleScreen(this.finaleStep, this.state.nickname, () => {
          this.finaleStep++;
          this.show("finale");
        }, () => this.openMap()));
      case "intro":
        return append(main, this.renderIntro());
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
        this.clinicalEpisodeIds.size ? "Follow the island trail to the coastal clinic." : "Follow the island trail, gather clues, and solve two field puzzles."),
      element("p", "demo-label", this.clinicalEpisodeIds.size ? "Clinical campaign" : "Synthetic demo · Nonclinical"),
    );
    const controls = element("div", "title-controls");
    if (this.profileEnabled) {
      const next = () => {
        if (this.canResume || this.state.screen === "end") this.show(this.state.screen);
        else this.openMap();
      };
      if (this.state.nickname) controls.append(element("p", "welcome-name", "Welcome back, " + this.state.nickname + "."));
      controls.append(button(this.state.nickname ? "Continue" : "New Game", () => {
        if (this.needsWelcome) this.showWelcome(next);
        else next();
      }, { className: "game-button amber-button", shortcut: 1, primary: true, focusKey: "title-continue" }));
      if (!this.needsWelcome) controls.append(button("Replay introduction", () => this.showWelcome(() => this.openMap()), {
        className: "game-button quiet-button", shortcut: 2, focusKey: "title-replay-welcome",
      }));
      return append(stage, image, append(plaque, controls));
    }
    if (this.canResume) {
      controls.append(button(this.clinicalEpisodeIds.has(this.state.currentEpisodeId) ? "Resume episode" : "Resume demo", () => this.show(this.state.screen), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    }
    controls.append(button("Open island map", () => this.openMap(), {
      className: this.canResume ? "game-button quiet-button" : "game-button amber-button",
      shortcut: this.canResume ? 2 : 1, primary: !this.canResume,
    }));
    return append(stage, image, append(plaque, controls));
  }

  showWelcome(after) {
    this.afterWelcome = after;
    this.welcomeStep = 0;
    this.show("welcome");
  }

  advanceWelcome() {
    if (this.welcomeStep >= 4) {
      const next = this.afterWelcome ?? (() => this.openMap());
      this.afterWelcome = null;
      this.onAction({ type: "COMPLETE_WELCOME" });
      next();
    } else {
      this.welcomeStep++;
      this.show("welcome");
    }
  }

  showFinale() {
    if (!this.campaignComplete) return;
    this.finaleStep = 0;
    this.show("finale");
  }

  renderCampaign() {
    const page = element("section", "map-screen");
    const description = this.clinicalEpisodeIds.size ? "Choose an available waypoint to start or resume an episode."
      : this.canResume ? "Return to an active waypoint to resume your demo." : "Choose an available waypoint to begin a fictional demo.";
    append(page, heading("Campaign", "Island Map", description));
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
    const shareable = [];
    let currentId;

    for (const slot of this.campaign) {
      const available = this.engine.canOpenEpisode(slot.episodeId);
      const complete = available && this.state.completedEpisodes.includes(slot.episodeId);
      const resume = this.engine.canResumeEpisode(slot.episodeId);
      const clinical = this.clinicalEpisodeIds.has(slot.episodeId);
      if (available && clinical && CHAPTER_IDS.includes(slot.episodeId)) shareable.push(slot);
      const current = clinical && resume && slot.episodeId === this.state.currentEpisodeId;
      if (current) currentId = slot.episodeId;
      const status = current ? "Current week · Resume episode" : slot.unavailable ? "Unavailable · Retry" : resume ? (clinical ? "Resume episode" : "Resume demo")
        : complete ? "Completed · Replay" : available ? (clinical ? "Start episode" : "Play demo") : "Coming soon";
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
        if (current) marker.setAttribute("aria-current", "location");
        board.append(marker);
      }

      const stop = button(slot.title, activate, {
        className: "waypoint-button" + (available ? " is-available" : "") + (selected ? " is-selected" : ""),
        shortcut: slot.slot, primary: available, focusKey: "stop-" + slot.slot,
      });
      stop.append(element("span", "waypoint-status", status));
      if (current) stop.setAttribute("aria-current", "location");
      list.append(append(element("li"), stop));
    }

    const selection = this.campaign.find((slot) => slot.slot === this.selectedWaypoint);
    append(waypoints, title, this.reviewButton(), shareable.length && this.learningButton(this.state.currentEpisodeId),
      chapterLinks(shareable, currentId), list, selection && element("p", "map-note", selection.title + " will open in a future episode."),
      this.campaignComplete && button("View Credits", () => this.showFinale(), {
        className: "game-button amber-button map-credits", focusKey: "map-credits",
      }));
    return append(page, append(layout, board, waypoints));
  }

  renderNotebook(titleTag = "h2") {
    const ctx = this.clinicalContext();
    if (ctx) return clinicalChart(ctx, { full: titleTag !== "h2", titleTag, editable: this.state.screen === "encounter" });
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
          multilineText("p", "note-text", entry.text),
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
    if (encounter?.clinical) return clinicalEncounter(this.clinicalContext());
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
      if (challenge.hint) answer.append(mentorHint(challenge.hint));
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
    const task = this.engine.currentEncounter()?.challenges.find(({ id }) => id === this.state.feedback?.challengeId);
    result.tabIndex = -1;
    result.dataset.feedbackHeading = "true";
    return append(panel,
      result,
      element("p", "", this.state.feedback?.message ?? "Review your observations and try again."),
      correct && task && task.type !== "sequence" && distractorDetails(task.options, task.correct),
      button(correct ? "Continue" : "Review and retry", () => this.onAction({ type: correct ? "CONTINUE" : "RETRY" }), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }),
    );
  }

  renderIntro() {
    const episode = this.engine.currentEpisode();
    const page = element("section", "interlude scene-interlude");
    const controls = append(element("div", "paper interlude-controls"),
      element("h2", "panel-title", "Clinical intake"),
      element("p", "", episode.encounters.length + " encounters"),
      button("Meet the first patient", () => this.onAction({ type: "CONTINUE_INTRO" }), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    return append(page, heading("Week " + episode.week + " · " + episode.block, episode.title),
      append(element("div", "interlude-layout"), scene(episode.introScene, episode.intro), controls));
  }

  renderTransition() {
    const episode = this.engine.currentEpisode();
    const next = this.engine.currentEncounter();
    const page = element("section", "interlude scene-interlude");
    const controls = element("div", "paper interlude-controls");
    const clinical = this.clinicalEpisodeIds.has(episode.id);
    append(controls, element("h2", "panel-title", "Next stop"), element("p", "", next?.scene?.location ?? next?.title),
      button(clinical ? "Meet the next patient" : "Approach the depot", () => this.onAction({ type: "CONTINUE_TRANSITION" }), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    return append(page, heading(clinical ? "Week " + episode.week + " · Between encounters" : "Synthetic demo · On the trail",
      clinical ? "A second patient arrives" : "The signal carries onward"),
      append(element("div", "interlude-layout"), scene(episode.transitionScene, episode.transition), controls));
  }

  renderEnd() {
    const episode = this.engine.currentEpisode();
    if (this.clinicalEpisodeIds.has(episode.id) && episode.encounters.length === 2) {
      return episodeReview(episode, this.engine, () => this.openMap(), () => this.openDialog("codex"), this.rank?.account,
        this.campaignComplete ? () => this.showFinale() : undefined, this.reviewButton(episode.id), this.learningButton(episode.id));
    }
    const encounter = this.engine.currentEncounter();
    const config = encounter?.clinical;
    const progress = this.engine.clinicalProgress();
    const page = element("section", "interlude");
    const controls = element("div", "paper interlude-controls");
    const stats = element("dl", "trail-stats");
    const summary = progress ? scoreSummary(progress) : null;
    const report = summary ? [
      ["XP credited", summary.xp], ["First-attempt accuracy", summary.firstCorrect + " / " + summary.attempted],
      ["Assessments mastered", summary.mastered], ["Observations logged", [...chartFindings(config, progress).values()].flat().length],
      ["Lab results", labResults(config, progress).length], ["Specimens released", availableSpecimens(config, progress).length],
    ] : [
      ["Encounters cleared", episode.encounters.length],
      ["Answer attempts", Object.values(this.state.attempts).reduce((sum, count) => sum + (Number(count) || 0), 0)],
      ["Observations logged", this.state.notebook.filter((entry) => entry.episodeId === episode.id).length],
    ];
    for (const [name, value] of report) {
      stats.append(append(element("div"), element("dt", "", name), element("dd", "", String(value))));
    }
    append(controls, element("h2", "panel-title", "Trail report"), stats,
      episodeAchievements(this.state.achievements, episode.id),
      button("Return to island map", () => this.openMap(), {
        className: "game-button amber-button", shortcut: 1, primary: true,
      }));
    const title = config ? episode.title + " · Report filed" : "The relay route is restored";
    return append(page, heading("Synthetic demo · Complete", title),
      append(element("div", "interlude-layout"), scene(episode.debriefScene, episode.debrief.summary), controls));
  }

  renderFooter() {
    const saveLabel = this.playtest ? "Playtest progress stays on this device" : "Game saves stay on this device";
    return append(element("footer", "game-footer"),
      element("span", "", "Number keys to choose · Enter to continue"),
      append(element("span", "save-status"), artImage("save", { className: "ui-icon", eager: true }),
        element("span", "", this.storageWarning ? "Local save unavailable" : saveLabel)),
    );
  }

  learningButton(weekId) {
    const control = button("Learning & feedback", () => {
      const weeks = learningWeeks(this.engine);
      if (!weeks.length) return;
      this.reviewPanel = learningPanel(weeks, weekId, this.playtest);
      this.openDialog("learning");
    }, { className: "game-button review-launch", focusKey: "learning" });
    control.setAttribute("aria-haspopup", "dialog");
    return control;
  }

  reviewButton(weekId) {
    const items = missedQuestions(this.engine, weekId);
    if (!items.length) return null;
    const control = button("Review missed questions (" + items.length + ")", () => {
      this.reviewPanel = missedReview(items);
      this.openDialog("missed");
    }, { className: "game-button review-launch", focusKey: "review-missed" });
    control.setAttribute("aria-haspopup", "dialog");
    return control;
  }

  openDialog(kind) {
    if (!this.dialog.open) this.dialogOpener = document.activeElement;
    this.analytics?.feature(kind);
    this.dialogKind = kind;
    this.dialog.classList.toggle("wide-dialog", kind === "missed" || kind === "learning" || kind === "codex" || kind.startsWith("ranked") || (kind === "notebook" && Boolean(this.clinicalContext())));
    this.renderDialog();
    if (!this.dialog.open) this.dialog.showModal();
  }

  refreshRankedView() {
    if (!this.dialog.open && this.state) this.render(this.state, this.engine);
  }

  finishRankedCase() {
    this.dialog.close();
    this.detour = null;
    this.onAction({ type: "CLINICAL", kind: "complete", rankedFinished: true });
  }

  clinicalContext() {
    const episode = this.engine.currentEpisode();
    const encounter = this.engine.currentEncounter();
    if (!encounter?.clinical) return null;
    const ranked = this.rank?.caseStatus(episode.id, encounter.id);
    return {
      episode, encounter, encounterIndex: this.state.encounterIndex,
      config: encounter.clinical, progress: this.engine.clinicalProgress(),
      settings: this.state.settings, spoken: this.spoken, chartSections: this.chartSections,
      openRanked: ranked && (ranked.stage !== "complete" || !this.engine.clinicalProgress().completedEver)
        ? () => this.rank.targetCase(episode.id, encounter.id) : null,
      action: (kind, options = {}) => this.onAction({ type: "CLINICAL", kind, ...options }),
      jumpTo: (tab, focusKey, resultId) => this.jumpToEvidence(tab, focusKey, resultId),
      openChart: () => this.openDialog("notebook"),
      openSpecimen: this.state.screen === "encounter" ? (id) => {
        this.detour = null;
        this.dialogKind = null;
        this.dialog.close();
        this.onAction({ type: "CLINICAL", kind: "open-specimen", id });
      } : null,
    };
  }

  renderDialog() {
    const close = button("Close", () => this.dialog.close(), {
      className: "game-button close-button", focusKey: "dialog-close",
    });
    close.autofocus = true;

    if (this.dialogKind?.startsWith("ranked")) {
      this.dialog.replaceChildren(this.rank.render(this.dialogKind), close);
      return;
    }

    if (this.dialogKind === "missed" || this.dialogKind === "learning") {
      if (this.dialogKind === "learning") close.autofocus = false;
      this.dialog.replaceChildren(this.reviewPanel, close);
      return;
    }

    if (this.dialogKind === "achievements") {
      const title = element("h2", "panel-title", "Achievements");
      title.id = "dialog-title";
      this.dialog.replaceChildren(title, achievementList(this.state.achievements),
        element("p", "muted-copy", "Your badges are saved in this browser."), close);
      return;
    }

    if (this.dialogKind === "notebook") {
      this.dialog.replaceChildren(this.renderNotebook("h1"), close);
      return;
    }
    if (this.dialogKind === "codex") {
      this.dialog.replaceChildren(codexPanel(this.engine.unlockedCodex(), close));
      if (this.clinicalEpisodeIds.size) {
        close.autofocus = false;
        const title = this.dialog.querySelector("#dialog-title");
        title.tabIndex = -1;
        title.autofocus = true;
        for (const item of this.dialog.querySelectorAll(".codex-entry")) item.open = false;
      }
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
    const animated = this.state.settings.typewriter === true;
    const animation = button("Animate dialogue text", () => this.onAction({ type: "SET_TYPEWRITER", enabled: !animated }), {
      className: "game-button", focusKey: "typewriter",
    });
    animation.setAttribute("aria-pressed", String(animated));
    this.dialog.replaceChildren(title, textSize, scales, append(element("div", "animation-setting"), animation));
    append(this.dialog, this.renderAudioSettings(), this.analyticsControls(true), append(element("div", "dialog-actions"),
      button("Reset progress", () => this.onAction({ type: "REQUEST_RESET" }), { className: "game-button reset-button" }),
      close,
    ));
    this.syncAudioControls();
  }

  renderFatal(error) {
    const panel = element("main", "paper fatal-screen");
    panel.id = "game-main";
    panel.tabIndex = -1;
    append(panel,
      heading("Game unavailable", "The trail couldn’t open", "Check your connection and try again."),
      element("p", "fatal-message", error instanceof Error ? error.message : "Unknown content error."),
      button("Retry loading", () => window.location.reload(), { className: "game-button amber-button" }),
    );
    this.root.replaceChildren(panel);
    this.root.setAttribute("aria-busy", "false");
    panel.focus();
  }
}
