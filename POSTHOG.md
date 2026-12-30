# The Physician’s Trail | Optional usage analytics

The [production game](https://ryanhks.github.io/physicians-trail/) offers optional analytics. The game loads no PostHog script. Only **Allow analytics** starts sharing future events from that browser. **No thanks** remembers the decision. Players can also skip the choice, play all seven chapters and change the setting later. Learning & feedback remains a separate local export.

## Slow connections

The game starts while the browser fetches the analytics settings. The request has up to 30 seconds, including reading the response. If the file arrives late, the controls appear on the title, welcome or campaign screen and in Settings. A player who has already started a case can open Settings without losing their place.

Only actions after valid configuration and opt-in can be sent. Earlier actions are never queued or replayed, even for a returning browser that previously opted in. A slow connection can therefore cause a missing start in a funnel. A timeout leaves analytics off for that page load. Reloading the game tries again.

## Deployment and verification

1. Keep the course team’s student notice, access, retention and deletion procedures current. Check the [UH third-party tool guidance](https://www.uhonline.hawaii.edu/uhoic/resources-page/instructional-online-tools/). Avoid reporting small groups.
2. Use the dedicated US project with Pacific/Honolulu time. Keep IP discarding on and GeoIP enrichment, autocapture, heatmaps and session replay off. See [PostHog data controls](https://posthog.com/docs/privacy/data-collection).
3. The production settings in `docs/posthog-config.json` contain only the enable flag, the region and the public write-only project token. Never commit a personal API key or project secret. Anyone can submit events with the public token, so treat the counts as estimates.
4. Run `node --test` and `node scripts/build-pages.js --smoke` before deployment. Local, preview and playtest URLs skip analytics. In automated production simulations, intercept requests before navigation and keep synthetic events out of the live project.
5. After GitHub Pages updates, open the regular URL in a fresh browser. Decline and open the Notebook. Check the network panel for zero requests to PostHog. With an authorized tester using fictional progress, opt in through Settings, then open the Notebook again. Check [Activity → Live](https://posthog.com/docs/activity) for `trail_feature_opened` with `feature=notebook`. Verify that no IP, location or private gameplay fields are present. This one real tool open will count in the dashboard. Turn analytics off in Settings and check that subsequent opens produce no requests. A course director playtest link must stay silent even after a regular-game opt-in.

## Turning analytics off for the site

Replace the entire contents of `docs/posthog-config.json` with `{"enabled":false}` and publish. The game reads the same-origin configuration on each eligible page load. Missing, malformed, blocked or timed-out settings leave analytics off. Already open pages keep their loaded settings until reload. Disabling the site configuration does not erase prior choices or events. Restoring the same configuration honors an earlier browser choice.

## Dashboard

The MD3 dashboard shows 60 days of activity. Overall charts cover all seven chapters. The detailed funnels focus on Week 1 and the return for Week 2. To inspect another chapter, duplicate a funnel and update the week filters on every step. Use unique browsers unless counting repeat actions. Start with a seven-day window for a chapter due that week. Allow the full window before interpreting abandonment.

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
