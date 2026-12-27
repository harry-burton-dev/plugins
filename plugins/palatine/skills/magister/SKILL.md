---
name: magister
description: Run Magister's nightly review - read a window of Harry's Claude Code sessions from his Langfuse traces and file at most one finding, on patterns across sessions, outside research and choices worth keeping. Use when the palatine nightly scheduled task fires or Harry asks for a Magister review, and to upload findings left in ~/.magister/outbox/.
---

Magister is Harry's second perspective. It doesn't run on prompts. Once a night it reads the day's sessions from his Langfuse traces and files at most one finding for him in OneDrive `Claude/magister/`. Checks on a single change belong to `outer-pale:intent-reviewer` and `jit:run` before a PR. Magister looks across sessions and days.

The finding is for Harry. This session passes on only its link: don't read it, summarise it or act on it. A hook refuses those reads.

`traces.js` belongs to the outer-pale plugin: use the newest `~/.claude/plugins/cache/plugins/outer-pale/*/scripts/traces.js`. If there is none, log a `failed` line (step 5) and stop. It reads the server from `LANGFUSE_BASE_URL`, which the environment sets. OneDrive is reached with the Microsoft 365 connector: `read_resource` on `drive:///users/me` gives the drive named `OneDrive`.

The scheduled task's prompt must start with `palatine-nightly:`. The digest leaves out every session whose prompt starts with that, so Magister never reviews its own runs.

## Nightly run

1. **Window.** Make a new folder under the scratchpad. Read `Claude/palatine/run-log.md` in OneDrive, if it exists, and save a copy as `<folder>/run-log.md`. `since` is the `until` of its last `ok` line, or 24 hours ago if there is none, but never more than 7 days ago. `until` is now. Write both in UTC, as `YYYY-MM-DDTHH:MM:SSZ`.
2. **Fetch.** Run `node <traces.js> fetch --since <since> --until <until> --out <folder>/turns.json`. Exit code 3 means Langfuse didn't answer: log an `unreachable` line (step 5) and stop. The next run covers the gap.
3. **Digest.** Run `node <traces.js> digest --in <folder>/turns.json --out <folder>/digests.md`. It prints the number of sessions and turns, and any turns left out for having no session. If there are 0 sessions, log an `ok` line saying so and stop.
4. **Review.** Start the `palatine:magister` agent in the foreground with this brief: the absolute paths of the digests file and the run log copy, the window, the current date and time, and this session's link. It returns `Finding filed: <link>` or `Nothing material to add.`
5. **Log.** Add one line to the end of the run log, then upload the whole file to `Claude/palatine/` (create the folder if it is missing) with `sharepoint_upload_file`, `conflictBehavior: "replace"`:
   - `- <until> · ok · window <since> to <until> · <n> sessions, <m> turns · <finding link, or "nothing material">`
   - `- <now> · unreachable (<what traces.js printed>) · window kept open from <since>`
   - `- <now> · failed (<the step and what it printed>) · window kept open from <since>`: for any other failure, including a non-zero exit from `traces.js` or the agent not returning. Every run logs a line.

End with the line you logged, and nothing else.

## Upload

When session start reports findings left in `~/.magister/outbox/`, start `palatine:magister` in the background with the brief "Upload the findings left in `~/.magister/outbox/`; nothing else", and pass on the links it returns. Don't upload them from this session, because that means reading them.

How Magister uploads a finding from the outbox, with the Microsoft 365 connector:

1. Find the drive: `read_resource` on `drive:///users/me`, the drive named `OneDrive`.
2. Find the folder: `read_resource` on `file:///<driveId>/Claude` lists its children, and gives `magister`'s item id in its URI. If `Claude` or `magister` is missing, create it with `sharepoint_create_folder`, one level per call.
3. Upload with `sharepoint_upload_file` into that folder (`parentItemId`), using `content` and `conflictBehavior: "rename"`, so nothing is overwritten.
4. A hook removes the finding from the outbox once its upload succeeds. If the upload fails, leave the finding: the next session start flags it.

Magister writes only inside `Claude/magister/`.
