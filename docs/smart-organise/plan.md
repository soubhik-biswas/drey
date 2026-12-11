# Smart Organise: plan (Stages 0 to 4)

Research is in [research.md](research.md); every choice below is logged in [decision-log.md](decision-log.md).

## Stage 0: Discovery

**Goal in one line:** let anyone tidy a messy folder in the browser in under a minute, safely, and keep the same rules when their files move into Drey.

**Real job:** "My Downloads, Desktop or camera dump is a pile. I want it in sensible folders without spending an evening, and without the risk of losing anything."

**Exact user:** a person with a 500 to 20,000 file folder (Downloads, a phone export, a client folder), comfortable with a browser, not with scripts. Secondary: a Drey owner tidying a folder in their own storage.

**Today's workarounds:** dragging by hand; Hazel on Mac (hard rules, Mac only); a cloud AI organiser that wants their files; a script from a forum; giving up.

**Kept ideas** (painful, frequent and valuable): sort by type and date, Downloads clean-up, photo folders by date taken, duplicates set aside, safe undo, plain-language rules. **Dropped for now:** autopilot (needs a desktop helper for local folders), team workspaces, plans and billing.

**Assumptions**

1. People will grant a website edit access to a folder if the preview is clear and undo is visible. *(Riskiest.)* Cheap test: demo mode first, then measure how many demo users choose a real folder, and how many of those apply.
2. Date taken and type cover most first runs; content AI is a second-run delight.
3. Chrome and Edge are enough for applying; other browsers can preview.

## Stage 1: Strategy

**Problem:** sorting a folder is tedious and feels risky, and today's tools are either powerful and hard, or easy and careless with your files.

**North Star:** files put where they belong per week (applied operations that were not undone within 7 days).

**Input metrics:** time from landing to first preview (target under 60 s); preview-to-apply rate; undo rate (healthy is low but not zero).

**Non-goals for this slice:** deleting anything; content recognition and OCR; autopilot; Drive and Dropbox; billing.

**Three approaches**

| | A. Browser organiser with a shared rule engine (chosen) | B. Desktop helper app | C. Cloud-only organiser inside Drey |
| --- | --- | --- | --- |
| Impact | High: zero install, grows into Drey | High for power users | Medium: needs setup first |
| Effort | Medium | High (signing, updates, three OSes) | Medium |
| Risk | Browser support (Chrome and Edge only for writes) | Trust in an installer | Misses the "before setup" promise |
| Reversibility | High: same engine moves to a helper later | Low | High |

**Why the others lose:** B is the right home for autopilot later, but it adds install friction before value. C ignores the biggest audience, people who have not set up storage.

**Second-order effects.** At 6 months: a library of shared rule packs becomes the growth loop, and local users become Drey sign-ups when they want the same rules on cloud files. At 24 months: the rule engine is the spine for autopilot (Drey's server worker for cloud, a small helper for local), content AI and team-shared rules; the engine's schema must therefore be versioned from day one (it is: `version: 1`).

## Stage 2: PRD

### User stories

1. **Try without risk.** Given a first-time visitor, when they press Try with sample files, then a sample folder of about 400 files is scanned and sorted on screen within 10 seconds, and Apply and Undo work on the sample files.
2. **Choose a folder.** Given Chrome or Edge, when they choose a folder, then every file in it (and its subfolders when "Include subfolders" is on) is read, with live progress, and hidden files are skipped.
3. **Pick a recipe.** Given a scanned folder, when they pick a recipe (By type, Photos by date, Downloads clean-up, Creator, Freelancer, Student, Photographer, Colour story), then its rules appear in order and the preview updates.
4. **Say it.** Given the Describe it box, when they type "put photos into folders by year and month", then a rule appears that reads back as "Photos → Photos/{year}/{month}", and any words it did not understand are listed.
5. **Build it.** Given a rule, when they change a condition, an action or a destination, or reorder rules, then the preview updates and invalid rules explain what to fix inline.
6. **Preview.** Given a plan, when they press Preview the sort, then files fly into their destination folders, each folder shows a count, and a summary says how many files move, how many stay, and how many folders will be made. Nothing on disk changes.
7. **Apply.** Given a preview, when they press the primary action ("Move 1,204 files"), then files are moved or copied with progress, never overwriting, and the result shows what changed and what could not be done, each with a reason.
8. **Undo.** Given a finished run, when they press Undo, then every file returns to where it was (renamed if its old name was taken since), and only empty folders that the run made are removed.
9. **Survive a closed tab.** Given a run interrupted by a reload or crash, when they come back, then a banner offers Finish the run or Put everything back, and the result is the same as if nothing had been interrupted.
10. **Share rules.** Given a rule set, when they choose Share, then they can download a rule pack file or copy a link; opening either loads the same rules after validation.
11. **Reel.** Given a finished preview, when they choose Make a reel, then a 9:16 video of the sort is recorded on the device and offered as a download.
12. **Cloud.** Given a signed-in Drey owner, when they choose Organise from a folder's More menu, then the same screen runs against that folder in their storage, using Drey's own move, copy, rename and tag.

### Edge cases and how they are handled

| Case | Handling |
| --- | --- |
| HEIC, RAW (CR2, CR3, NEF, ARW, DNG, RAF, ORF, RW2) | Typed as photos by extension; EXIF date and camera read without decoding; no thumbnail where the browser can't decode, a labelled tile instead |
| 100k files | Listing is streamed with progress; tiles capped at 600 for the animation, counts stay exact; ops run with a pool of 4; journal writes are per op |
| Nested folders | Optional recursion; files already where their rule would put them are left alone, so running twice changes nothing |
| Name collisions | Planned free names (`name (1).ext`), case-insensitive, re-checked just before each write |
| Folder name clashes with a file | That op is blocked with "A file named X is in the way" |
| Permission revoked mid-run | The failing op is marked, the run pauses as interrupted, and the banner asks for access again |
| Tab closed mid-move | Write-ahead journal: each op is marked "doing" before it runs and recovered by inspecting the source on return |
| Duplicates | Found by size then hash; moved to Duplicates or flagged, never deleted |
| Non-Latin and odd names | Names are kept as given (normalised to NFC); only characters no file system allows are replaced; Windows reserved names get a suffix; names are cut to 255 bytes keeping the extension |
| Low-memory devices | Thumbnails are 96 px, at most 600; images are decoded only when a rule needs colour; hashing reads in chunks |
| Read-only browsers | Preview and demo work; Apply explains why it needs Chrome or Edge |

### Privacy and trust contract

- **Never leaves the device in local mode:** file names, contents, metadata, rules and the journal. The page makes no network request with file data. Analytics are off unless consented, and never include names or contents.
- **Reversible:** every move, copy and rename, through Undo, including after a reload.
- **Needs consent:** folder access (the browser asks), edit access (asked at Apply, not at scan), and any future model download.

## Stage 3: Design

### Flow (target under 60 s to the first wow)

1. **Land** (`/organise`): headline, one primary "Choose a folder", "Try with sample files", a drop zone, three steps (Choose, Preview, Apply), and "Nothing leaves this computer".
2. **Scan** (2 to 20 s): tiles pop into a slowly turning pile; "Reading 3,214 of 10,500 files".
3. **Plan:** recipe chips, Describe it, the rules list; the right column shows destination folders with counts.
4. **Preview** (the hero, about 5 s): tiles fly in arcs into folder cards, which bump as counts rise. Nothing has moved yet.
5. **Apply:** the bottom bar's single primary action states the consequence ("Move 1,204 files into 9 folders"), with "Nothing is deleted or replaced. You can undo."
6. **Done:** before and after stats, failures with reasons, Undo, Make a reel, Organise another folder.

### States per screen

| Screen | Empty | Loading | Progress | Partial failure | Success | Undo |
| --- | --- | --- | --- | --- | --- | --- |
| Land | teaching hero | n/a | n/a | picker errors inline | n/a | resume banner if a run is waiting |
| Scan | "No files here" with "Include subfolders" hint | skeleton pile | live count | unreadable files counted and listed | ready | n/a |
| Plan | "No rules yet: pick a recipe or describe it" | facets loading with progress | n/a | invalid rule inline errors | preview counts | n/a |
| Apply | n/a | n/a | bar, counts, current folder | list of files that stayed, with reasons and a fix | stats | Undo button |
| Undo | n/a | n/a | bar | files kept, with reasons | "Everything is back where it was" | n/a |

### Microcopy (key strings)

- Primary on land: **Choose a folder**. Secondary: **Try with sample files**.
- Read-only browser: "This browser can preview but can't change folders. Open this page in Chrome or Edge to apply."
- Apply button: **Move 1,204 files** / **Copy 1,204 files** / **Rename 82 files**; under it: "Into 9 folders inside Downloads. Nothing is deleted or replaced. You can undo."
- Permission: "Drey needs permission to edit Downloads. Allow it in the browser prompt, then try again."
- Collision note: "14 files will get a number added, like photo (1).jpg, because the name is taken."
- Failure item: "invoice.pdf stayed in Downloads: the file was changed while organising."
- Done: "1,204 files organised in 6.2 s".
- Undo done: "Everything is back where it was. 9 empty folders that were made are gone."
- Resume: "A run stopped part way (412 of 1,204). **Finish it** or **Put everything back**."

### Motion spec

| Moment | Motion | Duration and ease | Reduced motion |
| --- | --- | --- | --- |
| Tile appears in pile | scale 0 to 1 with slight overshoot, pile turns slowly | 380 ms, back-out | instant |
| Sort flight | quadratic arc from pile to folder card, scale down, rotation unwinds; launches staggered on a square-root curve | 780 ms per tile, 4 s total stagger, in-out cubic | 120 ms cross-fade to counts |
| Folder count bump | scale 1 to 1.12 to 1 | 160 ms, drey ease | none |
| Stats count up | eased approach to target | about 600 ms | instant |
| Rule reorder | FLIP layout | 200 ms, move ease | instant |
| Panels and banners | rise 8 px and fade | 200 ms, drey ease | fade 120 ms |

Only transform and opacity animate. Interaction is never blocked during motion.

### Accessibility and keyboard

Every control is a real button or input with a label; 44 px targets; the rules list reorders with Move up and Move down buttons; the canvas is `aria-hidden` and the folder cards and a live region carry the same information; focus moves to the result heading after Apply and Undo; colours come from Drey tokens, which meet WCAG 2.2 AA in light and dark.

### Harsh review, then fixes

- *"Two primary buttons on the plan screen."* Fixed: only the bottom bar's action is navy; Preview is a default button.
- *"The rule builder reads like a database form."* Fixed: each rule reads as a sentence first ("Photos go to Photos/2026/12 December"); the builder opens on Edit.
- *"Undo hides after the toast."* Fixed: Undo stays on the result panel and in the resume banner after reloads, until the user starts a new run.
- *"The animation is a gimmick if it delays the work."* Fixed: Apply never waits for the animation; Skip is available, and the animation plays only on Preview.

## Stage 4: Technical design

### Architecture

```
 /organise page (React)                                    Drey server (cloud mode only)
 ┌───────────────────────────────────────────────┐         ┌──────────────────────────┐
 │ OrganiseApp: state machine (reducer)           │         │ /api/v1/list, /folders,  │
 │  ├─ RecipePicker, DescribeBox, RuleList        │         │ /files/move|copy|rename, │
 │  ├─ SortStage (canvas hero) + FolderCards      │         │ /tags/file               │
 │  └─ ApplyBar, ResultPanel, ResumeBanner        │         └────────────▲─────────────┘
 └──────┬──────────────────────┬─────────────────┘                      │
        │ facts                 │ plan / apply / undo                    │
 ┌──────▼──────────┐   ┌───────▼────────────────────────────┐   ┌───────┴──────────┐
 │ client/organise  │   │ lib/organise (pure, tested in Node) │   │ Source adapters   │
 │  scan.ts         │   │  schema.ts  validate rules/packs    │   │  local.ts (FS     │
 │  facts.worker.ts │   │  facts.ts   kinds, colour, shots    │   │   Access handles, │
 │  journal-idb.ts  │   │  pattern.ts {year}/{month}...       │   │   also the demo's │
 │  reel.ts         │   │  engine.ts  match rules             │   │   memory folder)  │
 └──────────────────┘   │  planner.ts free names, blocks      │   │  drey.ts (API)    │
                        │  language.ts plain words → rule     │   └───────────────────┘
                        │  templates.ts recipes               │
                        │  runner.ts  journaled apply / undo  │
                        └─────────────────────────────────────┘
```

### Data model

- `FileFacts`: id (relative path), dir (segments), name, ext, kind, size, modified, and optional taken, camera, hasLocation, width, height, duration, colour, screenshot, duplicateOf.
- `Rule`: id, name, enabled, match (`all` or `any`), when (conditions), then (action). Conditions: kind, extension, name, size, date, location, colour, orientation, screenshot, duplicate, duration, folder. Actions: move and copy (with a destination pattern and optional rename pattern), rename, tag, flag.
- `RulePack`: `{ version: 1, name, rules }`.
- `Plan`: ops (file, action, from, to, rule), unmatched count, folder summary (path, count, new or existing), collisions renamed, blocked ops with reasons.
- Journal (IndexedDB `drey-organise`): store `runs` (id, source kind and reference, including the directory handle, created, state, counts, created folders) and store `ops` (run id and index, op, status, final name, error).

### Sort-job state machine

```
idle → scanning → planning ⇄ previewing → applying → applied → undoing → undone
                     ↑            │            │  ↘ interrupted (resume: applying | undoing)
                     └────────────┘            └→ failed ops are listed; the run still ends applied
```

Op statuses: `pending → doing → done | failed | skipped`; undo adds `undoing → undone | kept`.

### Idempotent, resumable operations

Before an op runs it is marked `doing` in IndexedDB. On resume, a `doing` op is settled by looking at the source: destination present and source gone means done; source present and destination absent means run it; both present after a move means the copy finished, so the source is removed only if the sizes match. Running the same rules twice makes no changes, because files already in place are skipped at plan time.

### Performance budget

10k files: list under 5 s, EXIF for photos under 20 s in a worker pool, plan under 200 ms (pure, linear). Hero animation at 60 fps with at most 600 tiles on one canvas. UI never blocks: listing yields every 200 entries, facts run in a worker, ops run with a pool of 4.

### Source adapters

`Source` has `ensureDir`, `stat`, `move`, `copy`, `rename`, `removeIfEmpty`, and optional `tag`. Adapters never overwrite: they check, then write, and the cloud API refuses clashes itself. `local.ts` runs on any object shaped like a directory handle, which is how the demo folder (`memory-dir.ts`) and the Node tests exercise the same code as real folders.

### Threat model

- **Path traversal from patterns or imported packs:** every segment is sanitised; `..`, `.` and separators can't survive; destinations always resolve inside the chosen folder.
- **Malicious rule packs:** strict schema, size limits (50 rules, 10 conditions each, 200 characters per value), unknown fields rejected, no code or regex execution (name conditions are literal text).
- **Data loss:** no delete call outside a verified move fallback, a partial copy we made, a size-matched copy on undo, or an empty folder we made.
- **Privacy:** local mode never sends file data; shared links carry the pack only in the URL fragment.
- **Cloud:** all checks stay on the server; the client cannot do more than the signed-in user can.

### Failure recovery and observability

Each failed op keeps a human reason. Interrupted runs show the resume banner. The journal keeps the last 5 runs. Activity history in cloud mode comes from Drey's existing activity log. No file names are logged anywhere.

### Test plan

- Unit: schema (valid, invalid, hostile packs), patterns and sanitising (non-Latin, reserved names, long names), facts (kinds, screenshots, colour), engine (first match, any and all), language parser (a phrase table), templates (all valid).
- Property-based (seeded generators): for random trees and rule sets, plans never target an existing path, never produce two ops with the same target, and keep every destination inside the root; apply then undo restores the exact tree; resuming after a crash at any op gives the same end state.
- Integration: runner over the in-memory directory handle (move, copy, rename, collisions at apply time, permission errors, partial failures, undo of edited copies).
- End to end: a manual run in Chrome on a fixture folder and demo mode, with an FPS trace of the hero sort.
