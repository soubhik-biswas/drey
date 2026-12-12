# Smart Organise guide

Smart Organise tidies a folder in seconds, by rules you can read. It runs in your browser: files on your computer never leave it.

## Try it

1. Open `/organise` in Chrome or Edge on a computer. No account is needed.
2. Click **Choose a folder** and allow the browser to edit it, or **Try with sample photos** to see it on a made-up folder. In Safari, Firefox and on phones, sample photos is the main button, because those browsers can't open a folder for editing.
3. Wait while it reads the folder ("Reading 312 of 1,065"). **Cancel** stops it.
4. Pick a recipe, or type what you want under **Describe it** and press Enter:
   - `put screenshots in their own folder`
   - `blurry photos into Review`
   - `PDFs bigger than 20 MB into Big PDFs`
   - `photos by month`
5. The stage shows every destination folder with its exact count, and which folders are new. The bar at the bottom says the same thing in one sentence: "Move 780 files into 7 folders, all new".
6. Press **Play the sort** (or Space) to watch it. **Skip** jumps to the end, **R** replays.
7. Choose **Move** or **Copy**, then press **Move files**.
8. **Put everything back** (or Z) returns every file to where it was and removes the folders the sort made, if they are empty.
9. **Make a 9:16 reel** records one loop of the sort as a video you can save. File names never appear in it.

## Rules

Each row is one rule: which files, and the folder they go to. Rules run from top to bottom and the first rule a file matches decides where it goes, so put the most specific rules first.

- Drag a row by its handle, or focus the handle and use the Up and Down arrow keys.
- Type in the folder box to rename the destination. "by colour" and "by month" make one folder per colour or per month.
- The switch turns a rule off without removing it.

The eight recipes are Downloads clean-up, Photo clean-up, Colour story, By year and month, Photographer, Student, Creator and Freelancer.

**Describe it** turns a sentence into a rule on this device. No AI service is called and nothing is sent anywhere. It understands kinds of file, screenshots, duplicates, similar shots, blurry photos, sizes, dates and colours. If it can't tell which files you mean, it says so and adds nothing.

## What is safe

- Nothing is ever deleted or replaced. If a name is taken, the file is saved as `name (1).jpg`.
- Duplicates are exact copies, found by size and then by a hash of the contents. They go to a Duplicates folder and are never deleted. The copy with the shortest name stays.
- Every step is written to a journal in the browser before it happens. If the tab closes in the middle of a move, the next visit finishes putting the files back and offers **Resume**.
- If access to the folder is switched off part way, the run pauses and **Allow access again** carries on from where it stopped.
- A file that can't be moved is listed with the reason, and the rest carry on. **Try these again** retries only those.
- After a sort, the start screen offers **Put everything back** for a week, even after a reload.
- Undo leaves a file alone if it was moved or changed after the sort, and tells you.

## Keyboard

| Key | Does |
| --- | --- |
| Space | Plays the sort; pauses and resumes while it plays |
| R | Replays the sort |
| Z | Opens "Put everything back" when a sort is done |
| Escape | Closes the undo question or the reel |
| Up, Down | Move the focused rule |

## Inside Drey

In a library folder, open **More** and choose **Organise this folder**. You need to be able to change files there. The same rules then sort files in your storage, using what Drey already knows about them, so nothing is downloaded to be sorted.

## Limits

- Files directly inside the chosen folder are sorted. Files in its subfolders are left alone.
- Up to 200,000 files in one run.
- Safari, Firefox and phones can only sort the sample photos.
- Rules in plain words are read in English.
- The stage shows up to 96 pictures and 12 folder cards; the counts on them cover every file.
- Recognising what is in a photo, reading text inside files, watching a folder and scheduled clean-ups are not part of this version.

## Tests

- `npm test` runs the unit tests: rules, plan numbers, name clashes, duplicates, the journal and undo.
- `npm run test:e2e` builds the app and runs the browser tests in `e2e/` with Playwright: the whole flow on sample photos, undo back to the exact starting folder, recovery after a reload in the middle of a move, a check that nothing is requested from the network between choosing a folder and done, and reduced motion. The first run needs `npx playwright install chromium`.
