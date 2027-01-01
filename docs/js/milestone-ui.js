import { append, button, distractorDetails, element, heading, multilineText, scene, sceneArt } from "./ui.js";
import { artImage, STAFF_NAMES } from "./art.js";
import { finalChallengeCap, nickname, NICKNAME_LIMIT } from "./profile.js";
import { ACHIEVEMENT_ART, achievementTitle } from "./achievements.js";

const welcomeLines = [
  "Welcome to The Physician’s Trail. I’m Dr. Horio, your attending physician.",
  "We’ll make seven stops at clinics around the island.",
  "At each clinic I'll have you see a couple patients. We can work through the diagnoses and management together.",
  "Before we meet our first patient, how should I introduce you?",
];

export function nicknameInput(value = "") {
  const input = element("input", "trail-input");
  input.type = "text";
  input.value = value;
  input.maxLength = NICKNAME_LIMIT * 2; // The profile validates Unicode characters separately from UTF-16 units.
  input.required = true;
  input.autocomplete = "nickname";
  input.dataset.focusKey = "nickname";
  return input;
}

export function welcomeScreen(step, name, advance, confirm, animate) {
  const page = append(element("section", "interlude"), heading("First day on the trail", "Meet Dr. Horio"));
  const illustration = sceneArt({ art: "clinic-exterior", location: "Coastal clinic" });
  const panel = scene({ portrait: "attending", speaker: "Dr. Horio" },
    welcomeLines[step] ?? ("Good to meet you, " + name + ". Let’s take a look at the island map."),
    { animate, focusable: true });
  const history = step > 0 && append(element("details", "paper welcome-history"), element("summary", "", "Earlier dialogue"),
    append(element("ol"), ...welcomeLines.slice(0, step).map((line) => multilineText("li", "", line))));
  const controls = element("div", "paper interlude-controls");
  if (step === 3) {
    const input = nicknameInput(name);
    input.addEventListener("input", () => input.setCustomValidity(""));
    controls.append(prepareForm(input, "Nickname", "Confirm nickname", () => {
      const name = nickname(input.value);
      if (!name) {
        input.setCustomValidity("Enter a nickname of 1 to 24 characters.");
        input.reportValidity();
      } else confirm(name);
    }));
    input.dataset.welcomeNickname = "";
  } else {
    controls.append(button(step >= 4 ? "Continue to the trail" : "Continue", advance, {
      className: "game-button amber-button", shortcut: 1, primary: true, focusKey: "welcome-continue",
    }));
  }
  return append(page, append(element("div", "interlude-layout welcome-layout"), illustration,
    append(element("div", "welcome-conversation"), panel, history, controls)));
}

export function finaleScreen(step, name, advance, returnToMap) {
  const controls = { className: "game-button amber-button", shortcut: 1, primary: true, focusKey: "finale-continue" };
  if (step >= 2) {
    return append(element("section", "title-stage credits-stage"),
      artImage("title-screen", { className: "title-art", eager: true }),
      append(element("div", "title-plaque"),
        heading("Credits", "The Physician’s Trail", "A JABSOM MD3 Case and Diagnostic of the Week"),
        element("p", "credits-creator", "Created by Keliʻi Shontell"),
        button("Return to Island Map", returnToMap, controls),
      ));
  }

  const horio = step === 0;
  const address = name ? ", " + name : "";
  const farewell = horio
    ? "Thank you for helping me care for our patients" + address + ". I’ve enjoyed seeing how you work through a case, from the patient’s first words to the clues in the lab."
    : "Thank you for helping me with the kidney cases" + address + ". I hope you’ll take one question into your next clinic: How does this result fit with the patient’s story?";
  const mentor = scene(horio
    ? { portrait: "attending", speaker: STAFF_NAMES.attending }
    : { portrait: "nephrologist", speaker: STAFF_NAMES.nephrologist }, farewell, { focusable: true });
  return append(element("section", "interlude"), heading(null, "A Farewell at JABSOM"),
    append(element("div", "interlude-layout welcome-layout"),
      sceneArt({ art: "jabsom-entrance", location: "John A. Burns School of Medicine" }),
      append(element("div", "welcome-conversation"), mentor,
        append(element("div", "paper interlude-controls"), button(horio ? "Continue" : "See Credits", advance, controls)))));
}

export function prepareForm(input, label, submit, action) {
  const form = element("form", "trail-form");
  form.addEventListener("submit", (event) => { event.preventDefault(); action(); });
  return append(form, append(element("label", "trail-field"), element("span", "", label), input), submitButton(submit));
}

export function submitButton(label) {
  const submit = element("button", "game-button amber-button", label);
  submit.type = "submit";
  return submit;
}

export function singleChoiceForm(choices, prompt, label, onSubmit, disabled = false) {
  const form = element("form", "trail-form");
  const group = append(element("fieldset", "trail-fieldset"), multilineText("legend", "question", prompt));
  const commit = submitButton(label);
  commit.disabled = true;
  let answer = null;
  for (const choice of choices) {
    const radio = element("input");
    radio.type = "radio";
    radio.name = "trail-answer";
    radio.value = choice.id;
    radio.disabled = disabled;
    radio.addEventListener("change", () => { answer = choice.id; commit.disabled = disabled; });
    append(group, append(element("label", "trail-option"), radio, multilineText("span", "", choice.label)));
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (answer && !disabled) onSubmit(answer);
  });
  return append(form, group, commit);
}

// Discussion is optional. Keep it outside the graded task list and saved answers.
export function caseDiscussion(config) {
  if (!config.caseQuestions?.length) return null;
  const titles = { workup: "Workup", treatment: "Treatment", prognosis: "Prognosis" };
  const section = element("section", "case-discussion");
  for (const item of config.caseQuestions) {
    append(section,
      element("h3", "", titles[item.type] + " · Optional discussion"),
      multilineText("p", "", item.prompt),
      append(element("details"), element("summary", "", "Discuss the answer"),
        multilineText("p", "", item.explanation)));
  }
  return section;
}

export function practiceChallenge(config, progress, name, action) {
  const challenge = config.finalChallenge;
  const result = progress.finalChallenge;
  const panel = append(element("div", "paper interlude-controls"),
    element("p", "assessment-type", "Practice · One attempt per case"),
    element("p", "xp-total", "Up to " + finalChallengeCap(config) + " Challenge XP"),
  );
  if (result) {
    const selected = challenge.choices.find(({ id }) => id === result.answer);
    const feedback = answerFeedback(result, challenge.explanation);
    feedback.dataset.finalFeedback = "";
    feedback.tabIndex = -1;
    append(panel, multilineText("p", "", challenge.prompt),
      element("p", "", "Locked answer: " + selected.label),
      feedback,
      distractorDetails(challenge.choices, challenge.correct),
      caseDiscussion(config),
      button("Continue to the trail", () => action("continue"), {
        className: "game-button amber-button", primary: true, shortcut: 1,
      }));
  } else {
    panel.append(singleChoiceForm(challenge.choices, challenge.prompt, "Lock in answer", (answer) => action("lock", answer)));
  }
  return append(element("section", "interlude milestone-screen"),
    heading(name ? "Practice · " + name : "Practice", "Final Challenge"), panel);
}

export function answerFeedback(result, explanation = result.explanation) {
  return append(element("div", "feedback assessment-feedback " + (result.correct ? "is-correct" : "is-incorrect")),
    element("h3", "", (result.correct ? "Correct" : "Incorrect") + " · " + result.xp + " XP"),
    multilineText("p", "", explanation));
}

export function achievementList(achievements) {
  if (!achievements.length) return element("p", "muted-copy", "Complete clinical cases to earn achievements.");
  const list = element("ul", "trail-achievements");
  for (const { id } of achievements) {
    const label = achievementTitle(id);
    if (!label) continue;
    const image = element("img");
    image.src = new URL("../" + ACHIEVEMENT_ART[id], import.meta.url).href;
    image.alt = "";
    image.width = 32;
    image.height = 32;
    append(list, append(element("li"), image, element("span", "", label)));
  }
  return list;
}

export function episodeAchievements(achievements, episodeId) {
  const earned = achievements.filter((badge) => badge.episodeId === episodeId);
  return earned.length ? append(element("section"),
    element("h3", "", "Achievements earned in this chapter"), achievementList(earned)) : null;
}
