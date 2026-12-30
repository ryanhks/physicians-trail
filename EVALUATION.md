# The Physician’s Trail · MD3 pilot guide

## What to learn from Week 1

Use the game as formative practice. Two useful questions for the pilot are whether students can navigate it independently and whether the feedback helps them connect a finding to a diagnosis. The public practice files contain the answer keys. Keep XP and voluntary feedback separate from grades.

### A short facilitator script

> Please try Week 1 on your own device. Use a fictional nickname. Explore the first case as you normally would. You can stop whenever you like. Feedback is optional, and you can use the entire game without sharing anything.

Open the [Week 1 pilot](https://ryanhks.github.io/physicians-trail/?chapter=week-01&playtest=md3-pilot-1) in a regular browser tab. The shared playtest label selects a separate local save on each browser. Use the same browser and [return link](https://ryanhks.github.io/physicians-trail/?playtest=md3-pilot-1) to test Continue. Replace the playtest label in both links for a new round. Use a group label without student names. A shared computer and browser profile share the same local save.

Give the student time to explore before providing directions. A facilitator can use these tasks without revealing the controls.

| Task | Observe | If the student asks for help |
| --- | --- | --- |
| Find George’s first smear | Can the student locate the image or its description? | Point to the next required investigation and the Specimens tab. |
| Start the Mastery Check | Can the student finish the walkthrough and enter Mastery? | Check the case checklist together. |
| Close the tab, reopen and continue | Does the student return to the same case and workspace? | Verify that they used the same browser, profile and playtest link. Try a submitted step rather than an unsubmitted selection. |

Record each task as independent, assisted, blocked or untried. A student who never reached a task has not failed it. If a case stalls or progress disappears, reproduce the problem with a synthetic save before widening the pilot. For very small groups, discuss the experience and keep notes about the interface without names or individual scores.

### Debrief

Ask which finding changed the student's working diagnosis and which explanation, if any, helped. Ask what they would still want to check in a new case. A correct retry shows immediate correction. A different case at a later date would be needed to assess transfer or retention.

## Optional weekly feedback

Open **Learning & feedback** on the Island Map or in a weekly debrief. Students can use it before finishing a case. The panel shows available weeks only, including a comparison once there is Mastery activity. The skill breakdown uses question categories. It is a study aid and cannot certify clinical competence.

1. Select the week and expand **Optional feedback**. Skip any prompt. Week 1 includes the smear task. Every week covers starting Mastery, resuming, the usefulness of reasoning explanations and clues, and one improvement priority.
2. To include practice counts, check the separate box for that week. It is off by default and only appears when there are counts to share.
3. Choose **Preview feedback**. Changing any response or the counts checkbox clears the previous preview. Choose **Download feedback** only if you want a local JSON copy. Switching weeks keeps drafts separate while the window is open. **Clear responses** resets the selected week. Closing the window discards all drafts.
4. A download stays on the device until the student chooses to share or delete it. Closing the panel cannot delete an existing download. There is no in-game submission of feedback or instructor access to local saves. Separate [optional usage analytics](POSTHOG.md) exclude playtests and feedback data.

The file contains a format version, week, practice or playtest mode, selected fixed responses and any explicitly included weekly counts. It excludes nicknames, identifiers, playtest labels, dates, URLs, device details, XP, individual question responses, notes and handoffs. File metadata and sharing channels may identify a sender. Counts or unusual response combinations may also be recognizable in a small group.

## Private course summary

Decide who will review feedback, how students may share it, how long it will be kept and how to request deletion **before** requesting files. Use a private course channel and restricted storage. Never upload response files or reports to this public repository, an issue or GitHub Pages. Keep separate folders for different pilot rounds or cohorts. Use at most one file per participant per week. Preserve files with colliding names under different filenames. Identical answers can come from different people.

The local report requires Node 22.12+ and no installed packages. From the repository root, run the command below with a private folder outside the checkout. It prints a Markdown report to the terminal. To save it, redirect the output to a private location.

```powershell
node scripts/feedback-report.js "C:\Private\MD3\Pilot1"
```

The tool reads JSON files directly in that folder. It rejects a batch containing malformed files, invalid responses, unknown fields, unsupported versions or out-of-range counts. It leaves source files unchanged and omits filenames from output. Keep unrelated JSON outside the batch. The report counts files and cannot detect duplicate submissions, verify provenance or estimate participation among all enrolled students.

### Reading the results

Practice and playtest results stay separate by week. A group, survey item or metric needs five contributing files before it is reported. This is a display choice for the pilot. Individual option counts can be smaller. The report is still private. Avoid comparing overlapping batches to infer a single response.

| Measure | Numerator | Denominator |
| --- | --- | --- |
| Survey response | Files selecting an option | Files answering that question, including an explicit “Didn’t try” or “Didn’t use it” |
| Cases completed | Cases ever completed | Two cases per file that includes counts |
| First try correct | Mastery items solved immediately | Attempted items with known first-attempt history |
| Initial misses corrected | Initially missed items later solved | Corrected plus unresolved items |
| Mastery items solved | Solved items including prior credit | All attempted Mastery items |
| Final Challenges correct | Correct locked answers | All locked Final Challenges |

A zero denominator contributes no file to that metric. The report pools counts across contributing files, so students who try more items contribute more observations. Unattempted items, ungraded walkthroughs and missed-question practice add no attempts. Earlier credit without enough attempt history appears under `prior`. It contributes to solved counts only. These are voluntary snapshots. Changes in participation, case mix and question difficulty limit week-to-week comparisons.

For example, if learners often need help starting Mastery, observe the transition from the walkthrough in the next pilot. If learners correct many misses but find the clues unhelpful, ask them to explain their reasoning on a different case before interpreting the pattern as learning.
