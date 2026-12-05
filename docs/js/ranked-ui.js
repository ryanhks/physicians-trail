import { assessments, canCompleteClinical } from "./clinical-engine.js";
import { nickname } from "./profile.js";
import { append, button, distractorDetails, element, multilineText } from "./ui.js";
import { answerFeedback, nicknameInput, prepareForm, singleChoiceForm } from "./milestone-ui.js";

function actionButton(label, action, className = "game-button") {
  return button(label, action, { className });
}

function totals(row) {
  return row.baseXp + " base XP · " + row.challengeXp + " Challenge XP · " + row.totalXp + " total XP";
}

export class RankedDesk {
  constructor({ renderer, onNickname }) {
    this.renderer = renderer;
    this.onNickname = onNickname;
  }

  refreshPanel() {
    if (this.renderer.dialog.open && this.renderer.dialogKind?.startsWith("ranked")) {
      this.renderer.renderDialog();
      this.renderer.dialog.querySelector("[data-ranked-focus]")?.focus({ preventScroll: true });
    }
  }

  async perform(operation) {
    if (!this.client || this.busy) return;
    this.busy = true;
    this.error = "";
    this.refreshPanel();
    try {
      await operation();
    } catch (error) {
      this.error = error.message;
    } finally {
      this.busy = false;
      this.refreshPanel();
      this.renderer.refreshRankedView();
    }
  }

  async refreshAccount() {
    const id = this.client.savedSession()?.id;
    if (!id) return;
    const account = await this.client.dashboard();
    if (this.client.savedSession()?.id !== id) return;
    this.account = account;
    if (!this.account.nickname && this.account.role === "student" && this.renderer.state.nickname) {
      await this.client.setNickname(this.renderer.state.nickname);
      this.account = await this.client.dashboard();
    } else if (this.account.nickname && this.account.role === "student" && this.account.nickname !== this.renderer.state.nickname) {
      this.onNickname(this.account.nickname);
    }
  }

  clearAccount() {
    this.account = null;
    this.run = null;
    this.instructorRows = null;
    if (this.renderer.dialog.open && this.renderer.dialogKind?.startsWith("ranked")) {
      this.renderer.openDialog("ranked-account");
    } else this.renderer.refreshRankedView();
  }

  caseStatus(unitId, caseId) {
    return this.account?.cases.find((entry) => entry.unitId === unitId && entry.caseId === caseId);
  }

  targetCase(unitId, caseId) {
    const rated = this.caseStatus(unitId, caseId);
    if (!rated || !this.renderer.engine.canOpenEpisode(unitId) || this.busy) return;
    this.run = null;
    this.target = { unitId, caseId };
    this.renderer.openDialog("ranked-case");
    void this.perform(() => this.loadCase());
  }

  async loadCase() {
    const { unitId, caseId } = this.target;
    this.run = await this.client.openCase(unitId, caseId);
  }

  open() {
    this.error = "";
    this.renderer.openDialog("ranked-account");
    if (this.client?.savedSession()) void this.perform(() => this.refreshAccount());
  }

  render(kind) {
    const title = element("h2", "panel-title", {
      "ranked-account": "Player record", "ranked-case": "Ranked case assessment",
    }[kind]);
    title.id = "dialog-title";
    title.tabIndex = -1;
    title.dataset.rankedFocus = "";
    const panel = append(element("div", "trail-record"), title);
    if (this.error) {
      const error = element("p", "storage-warning", this.error);
      error.setAttribute("role", "alert");
      panel.append(error);
    }
    if (this.busy) {
      const loading = element("p", "chart-count", "Contacting the ranked server…");
      loading.setAttribute("role", "status");
      return append(panel, loading);
    }
    if (kind === "ranked-case") return append(panel, this.renderCase());
    return append(panel, this.renderAccount());
  }

  renderAccount() {
    const panel = element("div", "trail-record");
    const input = nicknameInput(this.renderer.state.nickname);
    panel.append(prepareForm(input, "Display nickname", "Save nickname", () => {
      input.setCustomValidity("");
      const name = nickname(input.value);
      if (!name) {
        input.setCustomValidity("Enter a nickname of 1 to 24 characters.");
        input.reportValidity();
        return;
      }
      if (this.account) void this.perform(async () => {
        await this.client.setNickname(name);
        this.onNickname(name);
        await this.refreshAccount();
      });
      else this.onNickname(name);
    }));
    input.addEventListener("input", () => input.setCustomValidity(""));
    panel.append(actionButton("Achievements", () => this.renderer.openDialog("achievements")));
    if (!this.client) return panel;
    if (!this.client.savedSession()) {
      const email = element("input", "trail-input");
      email.type = "email";
      email.required = true;
      email.autocomplete = "email";
      email.value = this.email ?? "";
      panel.append(prepareForm(email, "Roster email", this.email ? "Send another code" : "Send sign-in code", () => {
        const address = email.value.trim();
        void this.perform(async () => {
          await this.client.requestCode(address);
          this.email = address;
        });
      }));
      if (this.email) {
        const otp = element("input", "trail-input");
        otp.inputMode = "numeric";
        otp.autocomplete = "one-time-code";
        otp.required = true;
        panel.append(prepareForm(otp, "Email sign-in code", "Sign in", () => {
          const token = otp.value.trim();
          void this.perform(async () => {
            await this.client.verifyCode(this.email, token);
            this.email = null;
            await this.refreshAccount();
          });
        }));
      }
      return panel;
    }
    panel.append(actionButton("Sign out", () => void this.perform(async () => {
      await this.client.signOut();
      this.clearAccount();
    })));
    if (!this.account) return append(panel, actionButton("Reload player record", () => void this.perform(() => this.refreshAccount())));
    if (this.account.role === "instructor") {
      append(panel, element("h3", "", "Cohort standings"));
      for (const row of this.account.units) {
        panel.append(actionButton("View " + row.title, () => void this.perform(async () => {
          this.instructorRows = { unit: row.title, rows: await this.client.standings(row.unitId) };
        })));
      }
      if (this.instructorRows) {
        const list = element("ol");
        for (const row of this.instructorRows.rows) list.append(element("li", "", (row.nickname ?? "Unnamed player") + " · " + totals(row)));
        append(panel, element("h4", "", this.instructorRows.unit), list);
      }
    } else {
      append(panel, element("h3", "", "Your unit scores"),
        element("p", "", "Ranked case assessments are available after the core encounters at eligible waypoints."));
      for (const row of this.account.units) panel.append(element("p", "", row.title + " · " + totals(row)));
      for (const run of this.account.cases.filter(({ stage }) => stage !== "available")) {
        const episode = this.renderer.engine.episodes.get(run.unitId);
        if (!this.renderer.engine.canOpenEpisode(run.unitId)) continue;
        const patient = episode.encounters.findIndex(({ id }) => id === run.caseId) + 1;
        if (patient) panel.append(actionButton((run.stage === "complete" ? "Review " : "Resume ") +
          episode.title + " · Patient " + patient, () => this.targetCase(run.unitId, run.caseId)));
      }
    }
    return panel;
  }

  renderCase() {
    const run = this.run;
    if (!run) return actionButton("Reload saved attempt", () => void this.perform(() => this.loadCase()));
    const engine = this.renderer.engine;
    const episode = engine.episodes.get(run.unitId);
    const encounter = episode?.encounters.find(({ id }) => id === run.caseId);
    const config = encounter?.clinical;
    const panel = element("div", "trail-record");
    if (run.stage === "base") {
      const progress = config && engine.clinicalProgress(episode, encounter);
      const ready = progress && canCompleteClinical(config, progress) &&
        assessments(config).every((task) => (task.id !== config.diagnosis.id && task.optional) ||
          Object.hasOwn(progress.firstResponses, task.id));
      append(panel, element("p", "", "Supabase will score the first answer you submitted for each question in this playthrough. You may still review and retry in practice."));
      if (!ready) append(panel, element("p", "", "Finish the core case in this browser before sending it. If you started before first answers were saved, replay the case to submit a ranked result."));
      else append(panel, actionButton("Lock in case answers", () => void this.perform(async () => {
          this.run = await this.client.lockBase(run.unitId, run.caseId, progress.firstResponses);
          await this.refreshAccount();
        }), "game-button amber-button"));
    }
    if (run.stage === "challenge") {
      append(panel, element("h3", "", "Final Challenge"),
        element("p", "assessment-type", "One ranked attempt · Up to " + run.challenge.xp + " bonus XP"),
        singleChoiceForm(run.challenge.choices, run.challenge.prompt, "Lock in answer", (answer) => void this.perform(async () => {
          this.run = await this.client.lockChallenge(run.unitId, run.caseId, answer);
          await this.refreshAccount();
        })));
    }
    if (run.stage === "complete") {
      append(panel, element("h3", "", "Ranked case debrief"),
        element("p", "", (this.account?.nickname ?? this.renderer.state.nickname ?? "Student") + " · " +
          totals({ ...run, totalXp: run.baseXp + run.challengeXp })));
      if (run.challengeResult) {
        const choice = run.challenge.choices.find(({ id }) => id === run.challengeResult.answer);
        const authored = config?.finalChallenge?.id === run.challenge.id ? config.finalChallenge.choices : [];
        append(panel, element("p", "", "Locked Challenge answer: " + choice.label), answerFeedback(run.challengeResult),
          distractorDetails(run.challenge.choices, run.challengeResult.correctAnswer, authored));
      }
      const tasks = config ? assessments(config) : [];
      for (const result of run.base) {
        const question = run.questions.find(({ id }) => id === result.id);
        const authored = tasks.find(({ id }) => id === result.id)?.options ?? [];
        append(panel, append(element("details", "hint"), multilineText("summary", "", question.prompt),
          result.skipped ? element("p", "", "Optional question skipped.") : answerFeedback(result),
          result.correct && !["matching", "sequence"].includes(question.type) &&
            distractorDetails(question.choices, result.correctAnswer, authored)));
      }
      if (this.renderer.state.screen === "encounter" && this.renderer.engine.currentEpisode()?.id === run.unitId &&
        this.renderer.engine.currentEncounter()?.id === run.caseId) {
        panel.append(actionButton("Continue to the trail", () => this.renderer.finishRankedCase(), "game-button amber-button"));
      }
    }
    return panel;
  }
}
