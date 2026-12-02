import { findingKey } from "./state.js";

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

function makeButton(label, onClick, options = {}) {
  const button = element("button", options.className ?? "terminal-button");
  button.type = "button";
  button.textContent = options.shortcut ? `${options.shortcut}. ${label}` : label;
  button.addEventListener("click", onClick);
  button.disabled = Boolean(options.disabled);
  if (options.shortcut) {
    button.dataset.shortcut = String(options.shortcut);
    button.setAttribute("aria-keyshortcuts", String(options.shortcut));
  }
  if (options.primary) button.dataset.primary = "true";
  return button;
}

function pixelScene() {
  const scene = element("div", "pixel-scene");
  scene.setAttribute("aria-hidden", "true");
  append(
    scene,
    element("span", "pixel-moon"),
    element("span", "pixel-cloud cloud-one"),
    element("span", "pixel-cloud cloud-two"),
    element("span", "pixel-ridge ridge-back"),
    element("span", "pixel-ridge ridge-front"),
    element("span", "pixel-clinic"),
    element("span", "pixel-window"),
    element("span", "pixel-path"),
    element("span", "pixel-palm palm-one"),
    element("span", "pixel-palm palm-two"),
  );
  return scene;
}

function screenHeading(kicker, title, description = null) {
  const header = element("header", "screen-heading");
  const label = element("p", "eyebrow", kicker);
  const heading = element("h1", "screen-title", title);
  heading.tabIndex = -1;
  heading.dataset.screenHeading = "true";
  append(header, label, heading);
  if (description) append(header, element("p", "screen-description", description));
  return header;
}

function episodeNotebook(state, episode) {
  return state.notebook.filter((entry) => entry.episodeId === episode?.id);
}

export class GameRenderer {
  constructor(root, onAction, bundle) {
    this.root = root;
    this.onAction = onAction;
    this.bundle = bundle;
    this.notice = "";
    this.storageWarning = null;
  }

  setNotice(message) {
    this.notice = message;
  }

  setStorageWarning(message) {
    this.storageWarning = message;
  }

  render(state, engine) {
    document.documentElement.style.fontSize = `${state.settings.textScale * 100}%`;
    const frame = element("div", "game-frame");
    const live = element("p", "sr-only");
    live.setAttribute("role", "status");
    live.setAttribute("aria-live", "polite");
    live.textContent = this.notice;

    append(frame, this.renderTopbar(state), this.renderShell(state, engine), this.renderFooter(), live);
    this.root.replaceChildren(frame);
    this.root.setAttribute("aria-busy", "false");
    this.root.dataset.screen = state.screen;

    queueMicrotask(() => {
      if (document.activeElement === document.body) {
        this.root.querySelector("[data-screen-heading]")?.focus({ preventScroll: true });
      }
    });
  }

  renderTopbar(state) {
    const header = element("header", "topbar");
    const brand = element("div", "brand-lockup");
    append(
      brand,
      element("span", "brand-mark", "PT"),
      append(
        element("span", "brand-copy"),
        element("strong", "brand-name", "THE PHYSICIAN'S TRAIL"),
        element("span", "brand-subtitle", "FIELD TERMINAL // MILESTONE 01"),
      ),
    );

    const controls = element("div", "topbar-controls");
    const scales = [0.9, 1, 1.1, 1.2];
    const currentIndex = scales.indexOf(state.settings.textScale);
    append(
      controls,
      makeButton(
        "A−",
        () => this.onAction({ type: "SET_TEXT_SCALE", scale: scales[Math.max(0, currentIndex - 1)] }),
        {
          className: "icon-button",
          disabled: currentIndex <= 0,
        },
      ),
      element("span", "scale-readout", `${Math.round(state.settings.textScale * 100)}%`),
      makeButton(
        "A+",
        () => this.onAction({ type: "SET_TEXT_SCALE", scale: scales[Math.min(scales.length - 1, currentIndex + 1)] }),
        {
          className: "icon-button",
          disabled: currentIndex === scales.length - 1,
        },
      ),
      makeButton("Reset", () => this.onAction({ type: "REQUEST_RESET" }), {
        className: "topbar-button",
      }),
    );
    return append(header, brand, controls);
  }

  renderShell(state, engine) {
    const shell = element("div", "shell-grid");
    const episode = engine.currentEpisode();
    append(shell, this.renderTrailRail(state, episode));

    const viewport = element("main", "terminal-viewport");
    viewport.id = "game-main";
    viewport.tabIndex = -1;
    switch (state.screen) {
      case "campaign":
        append(viewport, this.renderCampaign(state, engine));
        break;
      case "encounter":
      case "feedback":
        append(viewport, this.renderEncounter(state, engine));
        break;
      case "transition":
        append(viewport, this.renderTransition(state, engine));
        break;
      case "end":
        append(viewport, this.renderEnd(state, engine));
        break;
      case "title":
      default:
        append(viewport, this.renderTitle(state));
        break;
    }
    append(shell, viewport, this.renderNotebook(state, episode));
    return shell;
  }

  renderTrailRail(state, episode) {
    const rail = element("aside", "trail-rail panel");
    rail.setAttribute("aria-label", "Trail status");
    append(rail, element("p", "panel-label", "TRAIL SIGNAL"));
    const beacon = element("div", "beacon-display");
    append(beacon, element("span", "beacon-core"), element("span", "beacon-ring"));
    append(rail, beacon);

    const route = element("ol", "route-list");
    for (let slot = 1; slot <= 7; slot += 1) {
      const item = element("li", "route-node");
      const config = this.bundle.campaign.find((entry) => entry.slot === slot);
      if (config?.episodeId === state.currentEpisodeId) item.classList.add("is-current");
      if (config?.episodeId && state.completedEpisodes.includes(config.episodeId)) {
        item.classList.add("is-complete");
      }
      append(item, element("span", "route-dot"), element("span", "route-copy", `W${slot}`));
      route.append(item);
    }
    append(rail, route);

    const status = element("dl", "status-list");
    append(
      status,
      append(element("div", "status-row"), element("dt", "", "MODE"), element("dd", "", "LOCAL")),
      append(element("div", "status-row"), element("dt", "", "CONTENT"), element("dd", "", "SYNTHETIC")),
      append(
        element("div", "status-row"),
        element("dt", "", "EPISODE"),
        element("dd", "", episode ? `0${episode.week}` : "--"),
      ),
    );
    return rail;
  }

  renderNotebook(state, episode) {
    const notebook = element("aside", "notebook panel");
    notebook.setAttribute("aria-label", "Field notebook");
    const header = element("div", "notebook-header");
    append(header, element("p", "panel-label", "FIELD NOTEBOOK"), element("span", "notebook-count", String(episodeNotebook(state, episode).length).padStart(2, "0")));
    notebook.append(header);

    const entries = episodeNotebook(state, episode);
    if (entries.length === 0) {
      append(
        notebook,
        element("p", "notebook-empty", "Optional observations will be logged here and retained on this device."),
      );
    } else {
      const list = element("ol", "notebook-list");
      for (const entry of entries) {
        const item = element("li", "notebook-entry");
        append(item, element("h2", "notebook-title", entry.heading), element("p", "notebook-text", entry.text));
        list.append(item);
      }
      notebook.append(list);
    }
    return notebook;
  }

  renderTitle(state) {
    const screen = element("section", "screen title-screen");
    append(screen, pixelScene());
    const content = element("div", "title-copy");
    append(
      content,
      element("p", "eyebrow", "A FICTIONAL RURAL HAWAIʻI EXPEDITION"),
      (() => {
        const title = element("h1", "hero-title", "THE PHYSICIAN'S TRAIL");
        title.tabIndex = -1;
        title.dataset.screenHeading = "true";
        return title;
      })(),
      element("p", "hero-deck", "A desktop-first learning adventure inspired by DOS-era field terminals. This milestone contains only a clearly labeled, nonclinical systems demo."),
      element("p", "demo-stamp", "SYNTHETIC DEMO // NO CLINICAL CONTENT"),
    );
    const actions = element("div", "title-actions");
    append(
      actions,
      makeButton("Enter trail terminal", () => this.onAction({ type: "OPEN_CAMPAIGN" }), {
        className: "terminal-button primary-button",
        shortcut: 1,
        primary: true,
      }),
      element("p", "key-hint", "Use number keys, Tab, and Enter — or click any control."),
    );
    append(content, actions);
    append(screen, content);
    return screen;
  }

  renderCampaign(state, engine) {
    const screen = element("section", "screen campaign-screen");
    append(
      screen,
      screenHeading(
        "CAMPAIGN MAP // 7 INDEPENDENT SLOTS",
        "Choose a trail episode",
        "Only the synthetic engine demo is available in Milestone 1. Clinical episodes remain locked pending later development and faculty review.",
      ),
    );

    const grid = element("div", "campaign-grid");
    let shortcut = 1;
    for (const slot of [...this.bundle.campaign].sort((a, b) => a.slot - b.slot)) {
      const card = element("article", "episode-card");
      const top = element("div", "episode-card-top");
      append(top, element("span", "episode-week", `WEEK ${String(slot.slot).padStart(2, "0")}`));
      if (slot.status === "available") {
        append(top, element("span", "availability available", "DEMO READY"));
      } else {
        append(top, element("span", "availability", "COMING SOON"));
      }
      append(card, top, element("h2", "episode-title", slot.title));

      if (slot.status === "available") {
        const completed = state.completedEpisodes.includes(slot.episodeId);
        append(
          card,
          element("p", "episode-summary", "Two short, nonclinical logic encounters that exercise the trail engine."),
          makeButton(completed ? "Replay demo" : "Launch demo", () => this.onAction({ type: "START_EPISODE", episodeId: slot.episodeId }), {
            className: "terminal-button episode-button",
            shortcut,
            primary: true,
          }),
        );
        shortcut += 1;
      } else {
        append(card, element("p", "episode-summary muted", "Content not included in this milestone."));
      }
      grid.append(card);
    }
    append(screen, grid);
    return screen;
  }

  renderEncounter(state, engine) {
    const episode = engine.currentEpisode();
    const encounter = engine.currentEncounter();
    const screen = element("section", "screen encounter-screen");
    if (!episode || !encounter) return screen;

    append(
      screen,
      screenHeading(
        `SYNTHETIC DEMO // ENCOUNTER ${state.encounterIndex + 1} OF ${episode.encounters.length}`,
        encounter.title,
        encounter.vignette,
      ),
    );

    const actionPanel = element("section", "encounter-block");
    append(
      actionPanel,
      element("h2", "block-title", "Optional field actions"),
      element("p", "block-help", "Inspect in any order. Each observation is logged once."),
    );
    const actions = element("div", "action-stack");
    let shortcut = 1;
    for (const action of encounter.actions) {
      const finding = encounter.findings.find((item) => item.id === action.findingId);
      const revealed = state.revealedFindings[findingKey(encounter.id, action.findingId)];
      const row = element("div", "action-row");
      append(
        row,
        makeButton(revealed ? `${action.label} [LOGGED]` : action.label, () => this.onAction({ type: "REVEAL_FINDING", actionId: action.id }), {
          className: revealed ? "terminal-button action-button is-complete" : "terminal-button action-button",
          shortcut: revealed || state.screen === "feedback" ? null : shortcut,
          disabled: revealed || state.screen === "feedback",
        }),
      );
      if (!revealed && state.screen !== "feedback") shortcut += 1;
      if (revealed && finding) append(row, element("p", "inline-finding", finding.text));
      actions.append(row);
    }
    append(actionPanel, actions);
    screen.append(actionPanel);

    const challenge = encounter.challenges[0];
    const challengePanel = element("section", "encounter-block challenge-block");
    append(challengePanel, element("p", "challenge-label", "COMMIT YOUR ANSWER"), element("h2", "challenge-prompt", challenge.prompt));

    if (state.screen === "feedback") {
      const feedback = element("div", state.feedback?.correct ? "feedback-panel correct" : "feedback-panel incorrect");
      append(
        feedback,
        element("p", "feedback-status", state.feedback?.correct ? "SIGNAL CONFIRMED" : "SIGNAL MISMATCH"),
        element("p", "feedback-message", state.feedback?.message ?? "No feedback available."),
      );
      if (state.feedback?.correct) {
        append(
          feedback,
          makeButton("Continue", () => this.onAction({ type: "CONTINUE" }), {
            className: "terminal-button primary-button",
            shortcut: 1,
            primary: true,
          }),
        );
      } else {
        append(
          feedback,
          makeButton("Review findings and retry", () => this.onAction({ type: "RETRY" }), {
            className: "terminal-button primary-button",
            shortcut: 1,
            primary: true,
          }),
        );
      }
      challengePanel.append(feedback);
    } else {
      const options = element("div", "option-grid");
      for (const option of challenge.options) {
        append(
          options,
          makeButton(option.label, () => this.onAction({ type: "SUBMIT_ANSWER", challengeId: challenge.id, optionId: option.id }), {
            className: "terminal-button option-button",
            shortcut,
          }),
        );
        shortcut += 1;
      }
      challengePanel.append(options);
      if (challenge.hint) {
        const hint = element("details", "hint-box");
        append(hint, element("summary", "", "Need a nudge?"), element("p", "", challenge.hint));
        challengePanel.append(hint);
      }
    }
    screen.append(challengePanel);
    return screen;
  }

  renderTransition(state, engine) {
    const episode = engine.currentEpisode();
    const screen = element("section", "screen interstitial-screen");
    append(
      screen,
      pixelScene(),
      screenHeading("TRAIL LOG // WAYPOINT CLEARED", "The signal carries onward", episode?.transition ?? "The expedition continues."),
      makeButton("Approach the next station", () => this.onAction({ type: "CONTINUE_TRANSITION" }), {
        className: "terminal-button primary-button",
        shortcut: 1,
        primary: true,
      }),
    );
    return screen;
  }

  renderEnd(state, engine) {
    const episode = engine.currentEpisode();
    const screen = element("section", "screen end-screen");
    const attempts = Object.values(state.attempts).reduce((total, count) => total + Number(count || 0), 0);
    append(
      screen,
      screenHeading("DEMO COMPLETE // PROGRESS SAVED LOCALLY", "Trail terminal verified", episode?.debrief.summary ?? "The demo is complete."),
    );
    const summary = element("dl", "debrief-stats");
    append(
      summary,
      append(element("div", "debrief-stat"), element("dt", "", "Encounters cleared"), element("dd", "", String(episode?.encounters.length ?? 0))),
      append(element("div", "debrief-stat"), element("dt", "", "Answer attempts"), element("dd", "", String(attempts))),
      append(element("div", "debrief-stat"), element("dt", "", "Notebook entries"), element("dd", "", String(episodeNotebook(state, episode).length))),
    );
    append(
      screen,
      summary,
      element("p", "end-note", "Milestone 1 ends here. No clinical content, scoring, codex, or diagnostic images are included."),
      makeButton("Return to campaign", () => this.onAction({ type: "OPEN_CAMPAIGN" }), {
        className: "terminal-button primary-button",
        shortcut: 1,
        primary: true,
      }),
    );
    return screen;
  }

  renderFooter() {
    const footer = element("footer", "footer-bar");
    append(
      footer,
      element("span", "", "LOCAL SESSION"),
      element("span", "", this.storageWarning ?? "PROGRESS: DEVICE STORAGE"),
      element("span", "", "NO IDENTIFYING DATA COLLECTED"),
    );
    if (this.storageWarning) footer.classList.add("has-warning");
    return footer;
  }

  renderFatal(error) {
    const panel = element("main", "fatal-screen");
    panel.id = "game-main";
    append(
      panel,
      element("p", "eyebrow", "CONTENT VALIDATION FAILED"),
      element("h1", "screen-title", "The trail terminal could not start"),
      element("p", "fatal-message", error instanceof Error ? error.message : "Unknown content error."),
      element("p", "", "Check the local server and demo content, then reload. No progress was changed."),
    );
    this.root.replaceChildren(panel);
    this.root.setAttribute("aria-busy", "false");
  }
}
