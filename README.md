# physicians-trail
An interactive hematology and nephrology clinical adventure for medical students.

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
