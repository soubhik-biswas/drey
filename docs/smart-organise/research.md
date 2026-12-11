# Smart Organise: research

Researched 12 December 2026. Sources are listed at the end with what each one supports.

## Market

| Product | What it does well | Where it falls short for our user |
| --- | --- | --- |
| Hazel (Mac, about $42 one-time, version 6.1.2 in February 2026, macOS 13+) | Powerful watched-folder rules; long-time favourite on Mac forums | Mac only, rule editor is a wall of drop-downs, no plain language, no preview of a whole run, no visual undo |
| Sortd, Folder Organizer, Mouzi, Download Pilot | Quick Downloads tidy by extension | Extension buckets only; little preview; undo is "move them back yourself" |
| FilesMagicAI, NudgeFile, Foldora, AI File Sorter, Keep It Shot, Parafile | AI rename and folder suggestions | Many send names or content to a cloud model; reviewers keep asking "what if a rename goes wrong?"; installers needed |
| Google Photos, Apple Photos | Excellent on-device or cloud content understanding | Photos only, locked to their library, never touches your real folders |
| Eagle, Mylio, DEVONthink | Deep libraries and tagging | Import into their own library; heavy, paid, learning curve |
| Dropbox (Automated folders) | Cloud rules | Cloud only, simple rules, paid tiers |

Repeated complaints across product pages and reviews:

1. **"What happens if it goes wrong?"** Fear of automated renames and moves is the top worry. Reviewers tell people to back up first and test on a copy.
2. **"I have to install something / give it my files."** Cloud AI organisers send names or content off the device.
3. **"Rules are hard to write."** Hazel is loved but described as having no way to just say what you want.

## Technology

- **Folder access in the browser.** `showDirectoryPicker` and writable handles work in Chrome and Edge (since 86). Safari and Firefox do not support the picker and their vendors oppose it, so they get a read-only path (`<input webkitdirectory>`) that can preview but not write. `FileSystemHandle.move()` is not reliably documented, so it is feature-detected with a copy, verify size, then remove fallback (the method Neatify already uses).
- **Handles persist.** Directory handles can be stored in IndexedDB and re-permitted after a reload, which makes a durable undo journal possible without a server.
- **On-device AI.** Transformers.js v3 runs ONNX models on WebGPU or WASM; CLIP and SigLIP zero-shot image classification run in the browser (Hugging Face WebGPU CLIP demo, Transformers.js leaderboard runs of SigLIP base). Model weights are tens to hundreds of MB, which conflicts with a first "wow" under 60 seconds, so models must be an opt-in download after the first run.
- **Metadata.** `exifr` (already a Drey dependency) reads EXIF date, camera and GPS from the first chunk of a photo, including HEIC, without decoding the image. That gives "by date taken" for 10k photos within the 30 second budget; full image decodes do not, so pixel work (colour) only runs when a rule needs it.
- **Rendering.** Neatify animates up to 1,500 DOM tiles. A single canvas with `drawImage` per tile is cheaper per frame and keeps the main thread free, so the hero sort uses canvas, with DOM folder cards for accessibility.

## Three unmet needs

1. **See the whole result before anything moves**, with a clear count of what moves where and what stays.
2. **Undo that survives mistakes and closed tabs.** Not "Command-Z for the last file" but "put the whole run back", even tomorrow.
3. **Say it, don't build it.** "Put photos into folders by year and month" should be enough.

## Three "aha" moments to design around

1. **The pile flies into folders.** Sixty seconds after landing, a messy folder visibly sorts itself (the hero animation in preview, before any change).
2. **"Nothing has moved yet."** The preview shows exact destinations and counts; one tap applies it.
3. **"Put everything back."** Undo returns every file, and removes only the empty folders it made, even after a reload.

## Unfair advantage

Drey already owns the user's storage and index. The same rule runs on a laptop folder with no account and, once they connect storage, on their cloud files with Drey's move, tag, search and activity history behind it. Competitors are either local-only desktop apps or cloud-only services; none is a zero-install browser organiser that grows into the user's own drive.

## Sources

- Hazel price and version: [TextExpander, Keyboard Maestro vs. Hazel](https://textexpander.com/?p=444577); review coverage: [G2 Noodle Hazel reviews](https://www.g2.com/products/noodle-hazel/reviews), [Noodlesoft reviews](https://www.noodlesoft.com/reviews/)
- AI organiser landscape and the "what if it goes wrong" worry: [Setapp, best AI file organizer for Mac](https://setapp.com/ai/best-ai-file-organizer-for-mac), [Product Hunt: Files Magic AI](https://www.producthunt.com/p/files-magic-ai/my-downloads-folder-had-4-000-files-so-i-built-an-ai-to-fix-the-mess), [Product Hunt: NudgeFile](https://www.producthunt.com/p/nudgefile/nudgefile), [Product Hunt: Foldora](https://www.producthunt.com/p/undefined/i-built-foldora-local-ai-tool-that-organizes-messy-folders-automatically), [Product Hunt: Mouzi](https://www.producthunt.com/p/self-promotion/mouzi-organize-downloads-folder-automatically), [Linux Handbook: AI File Sorter](https://linuxhandbook.com/blog/ai-file-sorter/), [Folder Organizer on the App Store](https://apps.apple.com/app/id1157611424)
- Browser folder access: [caniuse showDirectoryPicker](https://caniuse.com/mdn-api_window_showdirectorypicker), [Web features explorer: file system access](https://web-platform-dx.github.io/web-features-explorer/features/file-system-access), [Chrome: the File System Access API](https://developer.chrome.com/articles/file-system-access/)
- On-device models: [Transformers.js WebGPU guide](https://huggingface.co/docs/transformers.js/guides/webgpu), [Xenova WebGPU CLIP demo](https://huggingface.co/spaces/Xenova/webgpu-clip/blob/main/index.html), [Transformers.js performance leaderboard: SigLIP base](https://huggingface.co/datasets/whitphx/transformersjs-performance-leaderboard-results/commit/745569ae0466656f996de06e36ec11ece17e216a)
