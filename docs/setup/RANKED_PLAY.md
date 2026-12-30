# Ranked play development setup

The Pages build starts in practice mode. New players meet Dr. Horio and choose a nickname. Returning players select **Continue** to reopen their saved trail. **Player Record** contains the nickname and, when configured, ranked scoring controls. The Achievements view is available with or without ranking and uses local gameplay records.

Ranked play uses the existing clinical questions and immediate teaching feedback. Supabase scores the first answer submitted for each question in the current playthrough using the original question weights. Practice retries can clear requirements for clinical progression. If a case has a final Challenge, its first server-accepted answer is locked before the ranked debrief. A wrong Challenge adds zero XP. Base XP, Challenge XP, and total XP are shown separately. A finished ranked case remains replayable in practice; old browser-only work is never automatically added to the standings.

Student UUIDs from Supabase Auth identify ranked results. Students sharing a nickname have separate records, and changing a nickname retains existing XP. Students can see their own ranked scores. The cohort standings in **Player Record** are available to roster-authorized instructors. Case definitions, answer keys used by the server, results, and roster membership live in a private schema. Practice questions and answers are visible in the Pages bundle by design.

## Provision a development project

1. Open a project explicitly designated for development, such as **Physicians Trail Dev**. Use test accounts and a test cohort. Run [the versioned migration](supabase/202612030001_ranked_trail.sql) once in its SQL Editor or apply it from a Supabase CLI workspace linked to that exact dev project. This file contains schema and functions and can be published alongside the setup guide.
2. In Supabase Authentication, disable public signup and anonymous login. Create confirmed test users via **Authentication → Users**. Configure the email sign-in template to include the code `{{ .Token }}`. Use configured SMTP for addresses outside the Supabase project team. The game signs in using the roster email and that code.
3. In the development SQL Editor, add one roster row per test user. Replace the UUID strings with the actual Auth user IDs from the development project. Keep this roster in the private database or other instructor-only material.

```sql
insert into trail_private.members (student_id, cohort_id, role) values
  ('00000000-0000-0000-0000-000000000001', 'dev-pilot', 'student'),
  ('00000000-0000-0000-0000-000000000002', 'dev-pilot', 'student'),
  ('00000000-0000-0000-0000-000000000003', 'dev-pilot', 'instructor');
```

4. From the full project workspace, prepare the Week 1 scoring definitions. The exporter verifies the approved case JSON before use. Its output includes answer keys. Store that output outside `docs/` and run it in the development SQL Editor. This command does not contact or change a database.

```powershell
node scripts/prepare-ranked-seed.js dev-pilot week-01 | Set-Content -Encoding utf8 ranked-week-01-private.sql
```

5. Enable the seeded cases in that dev cohort. The site also honors `docs/chapter-release.json` for map access. Week 1 awards 60 Challenge XP for Patient A and 100 for Patient B. Weeks 2–7 award 60 Challenge XP per patient.

```sql
update trail_private.cases set enabled = true
where cohort_id = 'dev-pilot' and unit_id = 'week-01';
```

6. In a development copy of the site, edit **`docs/ranked-config.json`**. Set `enabled` to `true` and fill in the development project reference and its **publishable** key. Keep `environment` set to `development`. Enable the REST Data API for the `public` schema. Leave `trail_private` unexposed. Never place a secret, service-role key, roster, or generated seed in Pages. The public Pages copy is ready for practice with `enabled: false`.

```json
{
  "enabled": true,
  "environment": "development",
  "projectRef": "YOUR_DEVELOPMENT_PROJECT_REF",
  "publishableKey": "sb_publishable_REPLACE_ME"
}
```

The full authoring build preserves this config if it exists. The public practice check requires a file containing only `{"enabled": false}`. Keep any development configuration in a separate development copy. For the localhost test, serve `docs/` as static files. The separate faculty preview intentionally uses practice mode. Seed any other week with the same command using its `week-0N` ID, and enable it only when available for that cohort. Increment the revision argument for changed scoring definitions. Existing started attempts retain the definition and point weights captured when they began. Coordinate question edits with instructors before starting a new cohort.

Supabase documentation covers [passwordless sign-in](https://supabase.com/docs/guides/auth/auth-email-passwordless) and [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Author a final Challenge

The practice campaign requires exactly one Final Challenge per encounter in `docs/content/field-challenges.json`. Use a unique, stable lowercase `id`, `prompt`, two to eight `choices` (each with an `id` and `label`), `correct` set to a choice ID, and an `explanation`. Set `bonusXp` to an integer from 0 to 1,000 to override the default of 20% of that encounter’s base XP cap, rounded to the nearest integer. Mark core questions with `mechanism: true` to include them in Mechanism Mastery. Existing sequence tasks count by default. Use `mechanism: false` for sequences that do not test mechanism. See the [episode schema](clinical-episode.schema.json).

The site loads `docs/content/field-challenges.json` alongside the cases. Week 1, Patient A asks students to interpret a G6PD activity assay during hemolysis. [Clinical source](https://ashpublications.org/blood/article-pdf/35/1/90/754438/90.pdf#page=1). When you edit an approved source case itself, follow the existing faculty release process. Regenerate the development scoring definitions after edits to scored questions.

To edit a Challenge, find its week and patient ID and update the `prompt`, `choices`, `correct`, and `explanation`. Keep `correct` equal to one of the choice IDs. Omit `bonusXp` to use the default bonus. GitHub Pages picks up edits after deployment. In the separate authoring workspace, keep the same edits in `public/content/field-challenges.json` before generating an approved release. Preserve choice IDs and check existing locked answers before changing scoring.

The student-facing achievements use the browser's save. Ranked submissions are independent of the badge list.

## Development playtest

1. Open the practice Pages build in a fresh browser profile. Use **New Game**, advance Dr. Horio’s lines, and confirm a name with spaces using Enter. Reload and choose **Continue**. Complete a week with one correct and one incorrect Challenge answer and check the bonus total at the debrief. Replay the week from the map and verify that each Challenge shows the original locked answer.
2. In the configured development copy, sign in as two test students from separate browser profiles. Give them the same nickname. Finish the required core questions as each. For Patient A, choose **Open ranked assessment** and **Lock in case answers**. Correct and incorrect Challenge attempts should differ only in Challenge XP when the same core answers are submitted.
3. Reload before a Challenge is locked and resume through **Player Record**. After locking, reload and open the case again. The stored choice and award should be shown. Trying it in another tab with the same account should show the same locked result.
4. In two same-account tabs, open the same pending Challenge, choose different answers, and submit nearly simultaneously. Both responses should show the same accepted choice and XP. Repeat with a throwaway test account while dropping or ignoring the first response after the server receives it. Retry or reopen the case to recover the original result.
5. Complete Patient B and check the ranked totals. Replay Patient A in practice and confirm the ranked total is preserved. Change the nickname and verify the same ranked score remains.
6. Check that each student sees only their own score. An authenticated student’s `trail_standings` request should return permission denied. A direct insert or update to rankings should fail because there is no write grant and no RLS policy for either client role. An authorized instructor sees the two identically named rows in their cohort’s standings. Check with a second instructor in a separate cohort that the scores are invisible across cohorts.

Older local saves have no stored first answers. Students can continue those saves for practice, then start a fresh playthrough of the case if they want to submit ranked score. Before locking, an unsubmitted Challenge answer may need to be reselected on refresh. Accepted answers are retained by Supabase across devices.

The public practice checks are `node --test` and `node scripts/build-pages.js`. In the full authoring workspace only, a disposable local database check is available as `node scripts/check-ranked-db.js PATH_TO_PGLITE_DIST_INDEX_JS`. It runs the migration and generated seed in an in-memory PostgreSQL instance with test roles. Complete the hosted checks above in the development project to verify real email delivery, Supabase integration, and concurrent requests in separate database connections.
