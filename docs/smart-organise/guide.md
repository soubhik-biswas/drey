# Smart Organise guide

Smart Organise tidies a folder in seconds, by rules you can read. It runs in your browser: files on your computer never leave it.

## Try it

1. Open `/organise` in Chrome or Edge. No account is needed.
2. Click **Try with sample files** to see it on a made-up camera roll, or **Choose a folder** and allow access when the browser asks. Tick **Include files in subfolders** first if you want those too.
3. Pick a recipe, or type what you want in **Or say it in your own words**, one rule per line:
   - `Move blurry photos into Review`
   - `Screenshots into Screenshots by year`
   - `PDFs bigger than 20 MB into Big PDFs`
   - `Near duplicates to Similar`
4. Press **Play the sort** to watch where each file goes. The numbers on each folder are exact.
5. Press **Move N files**. Turn on **Copy instead, keep originals** to leave the originals where they are.
6. Not happy? **Put everything back** returns every file to where it was and removes the empty folders the sort made.

## Rules

A rule says which files (WHEN), what to do with them (THEN) and where they go (WHERE). Rules run from top to bottom and the first rule a file matches decides what happens to it, so put the most specific rules first. Use the arrows to reorder them and the switch to turn one off.

| WHEN | Means |
| --- | --- |
| Kind, Extension, Name, Size, Date | What the file is, what it's called, how big and how old |
| Screenshot | Named like a screenshot, in a Screenshots folder, or a picture the size of a screen |
| Duplicate copy | The same bytes as another file. The copy with the shortest name stays |
| Similar shot | Taken within 10 minutes of a better shot of the same scene. The biggest, sharpest one stays |
| Blurry | Much softer than the other photos in the folder, judged where the subject is |
| Colour | The light of a photo: golden, night and moody, sky and sea, green, bright or neutral |
| Location, Shape, Video length, Where it is | Whether it has a place saved, landscape or portrait, how long, which folder |

Folder names can use `{year}`, `{month}`, `{month-name}`, `{day}`, `{date}`, `{kind}`, `{ext}`, `{name}`, `{camera}` and `{tone}`. Click a token under the field to add it.

**Save rules** keeps them as a file and **Copy link** shares them. Whoever opens the link sees the rules and nothing else; the rules sit after the `#` in the address, which browsers never send to a server.

## What is safe

- Nothing is ever deleted or replaced. If a name is taken, the file gets a number, like `photo (1).jpg`.
- Every step is written down before it happens. If the tab closes in the middle, the page offers to finish the sort or put everything back the next time you open it.
- Undo leaves a file alone if it was changed after the sort, and tells you.
- Running the same rules again moves nothing that is already in place.
- On a browser without a native move, a move is a copy, a size check and then removal of the original, so the moved file gets a new "modified" date.

## Inside Drey

In a library folder, open **More** and choose **Organise this folder**. You need to be able to change files there. The same rules then sort files in your storage. Tags are saved as Drey tags. Similar shots and blurry photos use the photo analysis Drey already runs for Clean up, so they appear once Drey has read the photos.

## Limits

- Up to 200,000 files in one run.
- Safari and Firefox can preview a sort but can't change the folder.
- Rules in plain words are read in English.
- Recognising what is in a photo, reading text inside files, watching a folder and scheduled clean-ups are not part of this version.
