# physicians-trail
An interactive hematology and nephrology clinical adventure for medical students.

## Phase 3G · Learning and educational evaluation

Choose **Learning & feedback** on the Island Map or during a weekly debrief. Compare open weeks and inspect Mastery results by skill, including first tries, corrections and outstanding items. Final Challenges are counted separately. This view reads existing local progress without changing scores or saving new tracking events.

The production game offers [optional PostHog usage analytics](POSTHOG.md). Each browser starts with sharing off. Only an explicit opt-in allows future events. Playtests, ranked play, local builds and previews are excluded.

Optional weekly feedback is previewed and downloaded locally. Practice counts require a separate choice. No responses are sent to a server. See the [MD3 pilot guide](EVALUATION.md) for the Week 1 observation plan, student instructions, privacy boundaries and offline reporting with `node scripts/feedback-report.js PRIVATE_FOLDER`.

## Phase 3F · Reproduce the public practice build

GitHub Pages serves `docs/` directly. This checkout contains the practice game and its public answer keys. Keep student records, private seeds and development credentials outside it.

From a clean checkout with Node 22.12+ run the following commands. The tests and packaging step use only Node.

```sh
node --test
node scripts/build-pages.js
```

The build runs the course validator, checks the seven weekly files and 14 required Final Challenges, verifies the release flags, artwork, specimens and enabled audio, and requires ranked play to be disabled. It rejects unexpected files and symbolic links in the practice tree. On success it prints the path to a new temporary directory containing a byte-checked copy. You can serve that folder over local HTTP and remove it after review. The command leaves `docs/` unchanged.

### Browser smoke test

With Playwright and Chromium installed, run `node scripts/build-pages.js --smoke`. For a fresh local setup, use the following commands.

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/build-pages.js --smoke
```

Set `CHROMIUM_PATH` to use an existing Chromium executable. The test serves a fresh copy on loopback under `/physicians-trail/` and uses a disposable browser profile. It checks onboarding and released waypoints, then verifies a feedback download against the preview and checks the save for changes when a week is open. If a week is open, it enters the first available case and checks that Lab resumes after reload. It also simulates a slow analytics configuration on the production URL using intercepted requests and local files. It verifies that Settings stays interactive and retains keyboard focus when the controls arrive. The test removes its temporary copy on exit. No deployment or database is involved.

### Existing progress

Weeks 2–7 now have distinct Final Challenge IDs. An older locked response is recognized only for the matching week, patient and replacement question. The game grades the stored choice with the existing answer key, keeps the lock on replay and writes the canonical ID on the next normal save. A temporarily unavailable chapter keeps its original data until it loads. Preserve these IDs and choice IDs during copy edits.

### Separate authoring workspace

The original release builder is preserved in `scripts/build-approved-pages.js`. When `public/`, `ASSET_MANIFEST.json` and `release-approvals.json` are present, the standard build command routes to that builder, which checks approval records and writes `docs/`. A partial authoring workspace fails the build. Keep the private sources, root clinical schema, artwork, ranked seed tools and approval records together in that workspace. Sync reviewed changes back to the authoring sources before regenerating a release.

A public package verifies the committed practice material without granting faculty approval or changing release flags. See the [review register](CLINICAL_REFERENCES.md#specimen-and-faculty-review-register) for the recorded status.

## Playtesting with a fresh save

Share the [course director playtest link](https://ryanhks.github.io/physicians-trail/?playtest=course-directors). It starts a new local save on the first visit and resumes that save on later visits. The regular game link keeps each player’s existing progress. For another fresh round, use an unused `playtest` value such as `course-directors-round-2`.

## Case authoring

- Give each patient at least four separate interview topics that help support the diagnosis or distinguish it from a plausible alternative. Log each usable clue in the Field Notebook.
- Give each teaching, Mastery, and Challenge question at least four distinct responses. Give sequencing questions at least four steps.

Run `node scripts/check-course-content.js` to check the authored cases for both counts and validate the game data.

## Phase 3A regression checks

Run `node --test scripts/phase-3a.test.js` with Node 22.12+ and serve `docs/` over local HTTP for browser checks. Use a fresh playtest name to keep regular progress separate.

1. In Week 3, patient B, press each site number. Verify the marker, answer and full-screen view agree. Hide the markers, review Lab and return. Submit a wrong site, then retry. Check both mobile and desktop widths.
2. Verify the CT showing an absent spleen, the two Week 5 trauma images and Week 7 graft MRI read “Reported” in Lab and the full notebook. Check the delayed malaria results before and after the management decision.
3. Open one playtest in two tabs. Record a clue in one. The other tab should pause until reloaded. Reset and repeat with a different playtest name to verify isolation.
4. With a local server, simulate an unavailable chapter and verify that other chapters still load. Simulate a failed Final Challenges download and retry. The original save and locked answers should survive.

See [the clinical reference notes](CLINICAL_REFERENCES.md#phase-3a--clinical-reasoning-and-safety) for the five revised encounters.

## Phase 3B regression checks

Run `node --test scripts/phase-3a.test.js scripts/phase-3b.test.js` and `node scripts/check-course-content.js`. Serve `docs/` over HTTP. Use an isolated playtest at 320 px with 120% text, 390 px and desktop width.

1. Open the checklist in Week 1. A link should focus a question or order without recording it. Record the five required items and continue to the smear. In Week 2, verify that repeat studies explain which order comes first.
2. In Lab, expand and collapse panels, jump to urinalysis, filter abnormal results and restore All. Check that a collapsed request cannot fire from a number key. Open the notebook and jump to labs. Verify that the notebook and Lab keep separate views and the Close button stays clear of results.
3. Compare the Week 2 CBC and Week 5 arrival and next-morning studies. Check both zero sediment counts alongside the heme results. Week 6 referral reports should have no time comparison. To add a time series, list the encounter, time labels and matching test IDs in `docs/js/lab-results.js` and extend the pair checks.
4. Confirm Week 3 pending reports appear in feedback only after the management decision. Follow the new image links after diagnosis in Weeks 5B, 7A and 7B. Return to Mastery and verify the same question and score.

## Phase 3C clinical reasoning checkpoints

Each patient has an optional, ungraded handoff before the walkthrough. The draft is the notebook differential. Saving takes a copy for that playthrough’s debrief. Skipping leaves the differential in the notebook. Later note edits leave the copy intact. Starting a replay clears the old handoff and keeps notebook notes. Handoffs stay in the existing local save and never enter ranked answers or XP calculations.

Each week opens its debrief with a hypothetical change. Discuss it aloud or think it through, then choose **Reveal comparison** to see the rationale, attending summary and patient cards. The map and credits remain available independently.

For new cases, set `clinical.teachingSequence.handoffPrompt` to a question students can address with evidence available before teaching. Add `debrief.comparison.prompt` and `debrief.comparison.explanation` to the week. An optional `challengeCaseId` in the comparison reuses a final challenge explanation from that week. Week 5 uses this for the two pigments.

Run `node --test scripts/phase-3*.test.js` and `node scripts/check-course-content.js`. Serve `docs/` locally for the following checks.

1. In Week 1, submit a smear observation. Confirm the unmarked smear remains available. Edit the draft in the notebook, reload and save the handoff. The feedback and highlight should now appear.
2. In Week 2, check that Amy’s handoff comes before her walkthrough. Skip with a draft and confirm it remains in the notebook. Check that each patient’s debrief shows only the handoff explicitly saved for that patient.
3. In Week 5, reveal the comparison. Verify the hypothetical urine value stays separate from the actual laboratory record and the pigment explanation is available without a second graded question.
4. Check keyboard focus, 320 px at 120% text, 390 px and desktop. Resume an earlier save already in teaching or Mastery. It should continue at the same step.

## Phase 3D · Feedback and missed questions

Choose **Review missed questions** in the weekly debrief for that week's cases, or on the Island Map for all available weeks. The button appears when a completed patient has a saved miss. Use the question picker to move between cases, expand **Case evidence** for the chart and labs, or use the original specimen controls. A miss gives a clue. In review you can also choose **Show answer and explanation** after trying the question.

- Mastery uses the original first-attempt record, even after a successful retry. The locked practice Final Challenge stays locked.
- Walkthrough misses include the saved smear observation and questions from the completed walkthrough. Starting a case replay resets that walkthrough. The existing Mastery scores and Final Challenge remain available.
- Review keeps drafts and correct answers only while the dialog is open. Closing discards that session. It leaves the original answers, XP, achievements, notes and ranked records unchanged. Review uses the local practice save and has no submission endpoint.

When authoring a choice, give each incorrect option a short `feedback` clue and a separate `distractorExplanation` for after success. Write objectives as skills. Keep numbered specimen sites in place and preserve option IDs when balancing walkthrough answer positions.

Run `node --test scripts/phase-3*.test.js` and `node scripts/check-course-content.js`. For a manual check, miss a Mastery question, retry it and finish the week. Open review from the debrief, make a selection, switch questions and return. Confirm the draft survives. Retry, close, then reopen from the map. The original XP and first-attempt totals should be unchanged and the new session should start with no answers selected.

## Phase 3E · Specimens and weekly links

On the Island Map, **Current week** identifies the active case. Expand **Share a weekly chapter**, choose an available week and select **Copy link**. If the browser blocks clipboard access, copy the selected address manually. The link opens that week with the recipient’s regular local progress. To share a separate playtest, use the course director link above.

In a specimen, expand **Read the image description** to inspect the field in words. For a small original, **Source size** limits the fitted view to the original width in CSS pixels. **Reset view** restores the fitted view. Focus the image and use + or − to zoom and arrow keys to pan. Tab through numbered sites or press the matching number. A failed image opens its description and offers **Retry image**.

Run `node --test scripts/phase-3*.test.js` and `node scripts/check-course-content.js`. For browser regression checks, serve `docs/` and verify the following.

1. In Week 3B, inspect the accessible descriptions of each site and corresponding answer with the disclosure closed. Check focus at maximum zoom and in full screen. Close full screen and check the answer descriptions again.
2. Block the smear request. Choose a site, restore the connection and retry the image. The selection should remain intact without scoring an attempt.
3. Open the map from an active case. Test the link picker with a locked week and clipboard access denied. Confirm the copied address omits the playtest ID, extra parameters and fragment.

Keep the [specimen and faculty review register](CLINICAL_REFERENCES.md#specimen-and-faculty-review-register) current when replacing an image.
