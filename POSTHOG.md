# The Physician’s Trail | Optional usage analytics

The default build is off. The game loads no PostHog script and sends no data to PostHog until configured and explicitly allowed in that browser. All seven chapters work without opting in. Learning & feedback remains a separate local export.

## Course setup

1. Check the [UH third-party tool guidance](https://www.uhonline.hawaii.edu/uhoic/resources-page/instructional-online-tools/) and confirm the course's process for student notice, access, retention and deletion. Use the data for course improvement. Limit access to the course team and avoid reporting small groups.
2. Create a dedicated [PostHog project](https://posthog.com/docs/settings/projects) for the game. Set its time zone to Pacific/Honolulu. Under Settings → Project → General, discard IP data. Also disable GeoIP enrichment under Transformations. Keep autocapture, heatmaps and session replay off. Skip the generic tracking snippet. See [PostHog data controls](https://posthog.com/docs/privacy/data-collection).
3. Use only the public project token beginning with `phc_` and its matching region (`us` or `eu`). Never put a personal API key or project secret in this public repository. The public token allows submissions from outside the game. Treat these figures as estimates.
4. For a pre-release check, use a local browser override of `docs/js/analytics.js` on the production URL in an isolated browser with fictional progress. Change the config to enabled with a separate test project's region and public token in the override only. Use the ordinary game URL. A playtest link always suppresses analytics. Check [Activity → Live](https://posthog.com/docs/activity) and the browser Network panel. Decline first, then opt in from Settings, play a case, withdraw, and confirm that only events during opt-in arrived. Verify the payload and check for unexpected location data. Remove the override.
5. To launch, review the production config in `docs/js/analytics.js` with the course team. Set the token and region and change enabled to true. Run `node --test` and `node scripts/build-pages.js --smoke` before deployment. After publishing, verify the ordinary game and a playtest link in fresh browsers. Revert to the disabled config to stop collection on reload. Existing open pages retain their loaded code.

## Dashboard

Create a private MD3 dashboard and use **Add insight** for each chart. Use unique browsers unless counting repeat actions. Start with a seven-day window for a chapter due that week. Allow the full window before interpreting abandonment.

| Question | PostHog insight |
| --- | --- |
| How many browsers started each chapter? | Trends of `trail_week_started` broken down by `week`. Replays also count as starts when looking at total events. |
| Did they finish it? | Ordered funnel from `trail_week_started` to `trail_week_completed`. Filter both steps to the same week. Completion means leaving the second Final Challenge for the debrief. It does not establish that the debrief was read. |
| Which step loses the most players? | Ordered funnel of `trail_case_started`, `trail_walkthrough_started`, `trail_mastery_started`, `trail_final_opened`, `trail_case_completed`. Filter all steps to the same `week` and `case_slot` (A or B). Compare the two cases. |
| How often do people return? | Trend `trail_week_resumed` by week for resumed saves, including returns from the map. For chapter progression, use a funnel of Week 1 start to Week 2 start within 14 days. Repeat for adjacent weeks. Weekly retention measures elapsed calendar periods, not chapter numbers. |
| Which tools get opened? | Trend `trail_feature_opened` by `feature` for laboratory and specimens tab selections, notebook, codex or missed-question review. This measures opens, not every way of accessing the content. |

For the Monday–Friday release cycle, compare the same chapter's cumulative starts and completions before the Friday answer release. Include the denominator and follow-up window. Time between events includes breaks. Missing events can also reflect a blocker, offline use, changed consent or a different device. These data cannot establish attendance, reasons for leaving, learning gains or grades.

## What the game sends

The [event API](https://posthog.com/docs/api/capture) receives fixed event names, a timestamp, a random identifier stored separately from the game save, and only the fields listed above. Events request no person profile or GeoIP enrichment. Browser connections expose the IP address and normal network metadata to PostHog. The identifier links events across visits and is pseudonymous. Browser profiles may be shared. This is a public game, so visitors may be outside the cohort.

No nickname, question response, score, handoff, note, survey response, game save, page URL or referrer is included in the event payload. No historical events are sent. Turning analytics off in Settings removes the local identifier and stops future sending. It cannot retract past events. Resetting the regular game also opts out when analytics is configured. A later opt-in creates a new identifier. Changing projects requires a new choice. If the disclosure or event scope changes, increment the preference key version and ask again.
