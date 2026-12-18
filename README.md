# physicians-trail
An interactive hematology and nephrology clinical adventure for medical students.

## Playtesting with a fresh save

Share the [course director playtest link](https://ryanhks.github.io/physicians-trail/?playtest=course-directors). It starts a new local save on the first visit and resumes that save on later visits. The regular game link keeps each player’s existing progress. For another fresh round, use an unused `playtest` value such as `course-directors-round-2`.

## Case authoring

- Give each patient at least four separate interview topics that help support the diagnosis or distinguish it from a plausible alternative. Log each usable clue in the Field Notebook.
- Give each teaching, Mastery, and Challenge question at least four distinct responses. Give sequencing questions at least four steps.

Run `node scripts/check-course-content.js` to check the authored cases for both counts and validate the game data.
