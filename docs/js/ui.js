import { artImage, artUrl, displaySpeaker, STAFF_NAMES } from "./art.js";

export function element(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = text;
  return node;
}

export function multilineText(tag, className, text = null) {
  const node = element(tag, className, text);
  node.classList.add("multiline-text");
  return node;
}

export function append(parent, ...children) {
  parent.append(...children.filter(Boolean));
  return parent;
}

export function distractorDetails(choices, correct, authoredChoices = choices) {
  const correctIds = Array.isArray(correct) ? correct : [correct];
  const explanations = new Map(authoredChoices.map((choice) => [choice.id, choice.distractorExplanation]));
  const rows = [];
  for (const { id, label } of choices) {
    const explanation = explanations.get(id);
    if (correctIds.includes(id) || typeof explanation !== "string" || !explanation.trim()) continue;
    rows.push(append(element("details", "distractor-choice"),
      multilineText("summary", "", label), multilineText("p", "", explanation)));
  }
  return rows.length ? append(element("details", "hint distractor-explanations"),
    element("summary", "", "Why the other answers are wrong"), ...rows) : null;
}

export function button(label, activate, {
  className = "game-button", icon, shortcut, primary = false, disabled = false, focusKey,
} = {}) {
  const control = element("button", className);
  control.type = "button";
  control.disabled = disabled;
  if (focusKey) control.dataset.focusKey = focusKey;
  if (primary) control.dataset.primary = "true";
  const key = Number.isInteger(shortcut) ? element("kbd", "keycap", String(shortcut)) : null;
  if (key) {
    key.setAttribute("aria-hidden", "true");
    control.dataset.shortcut = String(shortcut);
    control.setAttribute("aria-keyshortcuts", String(shortcut));
  }
  append(control, artImage(icon, { className: "ui-icon", eager: true }), key, multilineText("span", "button-label", label));
  control.addEventListener("click", activate);
  return control;
}

export function heading(kicker, title, subtitle) {
  const header = element("header", "page-heading");
  const name = element("h1", "page-title", title);
  name.tabIndex = -1;
  name.dataset.screenHeading = "true";
  return append(header, kicker && element("p", "eyebrow", kicker), name, subtitle && multilineText("p", "page-subtitle", subtitle));
}

function lineWithTypewriter(speech, text) {
  const visible = multilineText("p", "dialogue-text");
  visible.setAttribute("aria-hidden", "true");
  const characters = Array.from(text);
  const duration = Math.min(2600, characters.length * 15);
  let finished = false;
  let start;
  const reveal = button("Reveal full line", finish, { className: "game-button reveal-line" });
  reveal.dataset.revealDialogue = "true";

  function finish() {
    finished = true;
    visible.textContent = text;
    if (document.activeElement === reveal) speech.focus({ preventScroll: true });
    reveal.hidden = true;
  }
  function frame(time) {
    if (!speech.isConnected || finished) return;
    start ??= time;
    const ratio = (time - start) / duration;
    if (ratio >= 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    visible.textContent = characters.slice(0, Math.floor(ratio * characters.length)).join("");
    requestAnimationFrame(frame);
  }
  append(speech, element("p", "sr-only", text), visible, reveal);
  requestAnimationFrame(frame);
}

export function sceneArt(presentation) {
  if (!presentation?.art) return null;
  return append(element("figure", "scene-frame"),
    artImage(presentation.art, { className: "scene-art" }),
    presentation.location && element("figcaption", "location-label", presentation.location),
  );
}

export function scene(presentation, dialogue, { animate = false, focusable = false } = {}) {
  const section = append(element("div", "scene"), sceneArt(presentation));
  const panel = element("div", "dialogue-panel");
  panel.style.setProperty("--dialogue-frame", "url(" + JSON.stringify(artUrl("dialogue-frame")) + ")");
  const portrait = artImage(presentation?.portrait, { className: "portrait" });
  const speech = element("div", "speech");
  const speaker = presentation?.speaker ? element("p", "speaker", displaySpeaker(presentation.speaker)) : null;
  if (focusable) {
    speech.tabIndex = -1;
    speech.dataset.dialogueFocus = "true";
  }
  append(speech, speaker);
  if (animate && dialogue.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) lineWithTypewriter(speech, dialogue);
  else speech.append(multilineText("p", "dialogue-text", dialogue));
  return append(section, append(panel, portrait, speech));
}

export function mentorHint(text, mentor = { speaker: STAFF_NAMES.attending, portrait: "attending" }) {
  return append(element("details", "hint"), element("summary", "", "Hint"), scene(mentor, text));
}
