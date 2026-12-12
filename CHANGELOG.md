# Changelog

## Unreleased

### Added

- Smart Organise at `/organise`: tidy any folder in the browser with no account or setup. Eight recipes, rules described in plain words, every destination folder with its exact count before anything moves, the sort played as an animation, Move or Copy, and one-click undo. Nothing is deleted or replaced.
- Sample photos are a real folder in the browser's private storage, so the move and the undo run for real in any browser.
- If the tab closes in the middle of a move, the next visit puts the files back and offers to resume. If access to the folder is switched off, the run pauses until it is allowed again. Files that can't be moved are listed with the reason and can be retried.
- On-device photo sense for rules: exact copies (kept in a Duplicates folder, never deleted), colour, similar shots and blurry photos.
- A 9:16 reel of the sort to save. File names never appear in it.
- Keyboard: Space plays the sort, R replays, Z opens undo, arrow keys reorder rules.
- Browser tests with Playwright (`npm run test:e2e`), including one that fails if anything is requested from the network between choosing a folder and done.
- Organise this folder, in a library folder's More menu, sorts files in your storage with the photo analysis Drey already has.
- A read-only `GET /api/v1/organise/facts` that lists a folder's files with the facts rules need.
- Feature flags through `NEXT_PUBLIC_DREY_FLAGS`.
- A new first screen for fresh installs: your own drive and Smart Organise side by side, each as a scene you can play with (hover, click to share, drag photos into folders, Sort, Replay, pause). Phones stack them and go straight to sample photos.
- `/organise?demo=1` opens Smart Organise with sample files.

### Fixed

- - On a phone, a folder with a long name no longer pushes the "More" button off the screen, and the folders above it keep their full names in the path at the top.
- - A file name that is shortened in the middle keeps the space between its words: "Read me first.md" no longer shows as "Read mefirst.md".
- Inviting someone while email is not set up says so before you send: "Email isn't set up, so you'll get a link to copy", and the button reads "Make invite link".
- "Forgot your password?" explains what to do when this Drey cannot send email, and shows the owner the reset command that fits how this Drey is hosted, with what it does.
- The checks list in setup and the first-read progress rows can no longer be left invisible when their entrance animation is cut short, for example by a result arriving while the rows are still appearing.
- Opening an address for a folder that does not exist no longer adds an empty folder of that name to search and the Library until the next full check.
- Search puts names that start with what you typed first, then sorts by name, so numbered photos come back in order. Long paths are cut at the start, keeping the last folder in view, and photos and videos show a small thumbnail in the search box results.
- The share dialog's title stays on one line: a long folder name is shortened in the middle and shown in full on hover.
- People and Albums keep a single "Invite someone" or "New album" button in the page at a time, instead of a desktop one and a phone one side by side for assistive tools.
- The strip under a photo in the viewer runs the full width, shows the photos around the open one, scrolls sideways and keeps the open photo in the middle.
- Photo and video cards in a folder show the date the picture was taken, and the sort control has "Date taken". Other files keep showing their last change.
- With one storage connected, its first page is headed "Library" with the storage's name underneath, in the breadcrumbs and in the tab title.
- Photo details read "Storage: Ready to open" instead of "Kept as: Ready", name the camera once ("NIKON Z 6_2", not "NIKON CORPORATION NIKON Z 6_2") and show the shutter speed. Photos already in Drey pick up the shutter speed after a quiet re-read in the background.
- Home's storage tile says "Ready to open", and leaves the breakdown out when everything is kept the same way.
- Cost, Settings, Tags, Notifications, Access review and other narrow pages sit in the middle of a very wide window instead of hugging the left edge.
- Notifications says "You're all caught up" once, not twice in different words, and the sleeping mascot's "z z Z" is drawn as shapes so it no longer turns up as page text.
- Vault has one heading before its form, and a new passphrase needs 12 characters, the same as an account password. Existing passphrases keep working.
- Tags and smart folders has a line under its title that says what the two are.
- Places says "None of these photos have a saved location" when every photo has been read and none carry one.
- The currency choice is a button on the Cost page itself, next to the budget button, instead of inside the "…" menu. Dollar figures stay the source; other currencies are converted for display.
- Phone backup opened on a computer shows a QR code and "Open Drey on your phone", with "Back up from this computer instead" underneath. On a phone it opens the backup form as before.
- Settings and About show help for the way this Drey is hosted. Docker steps only appear on a Docker install; on a hosting service such as Railway the address reads "Set by your host" and updating points to the host.
- Activity says where each thing happened in plain words: "You, in the browser", "On a phone", "Through a shared link" or "Drey, in the background", instead of "web" and "worker".
- In the photo viewer on a phone, tap the picture to hide or show the bars, double-tap or pinch to zoom, and drag to move around a zoomed picture. Swiping to the next photo is off while zoomed.
- On a phone the floating Upload button shows only on Photos and inside folders, so it no longer covers text on Home, Settings and other pages.
- A folder page on a phone keeps Share in view. Upload files, Upload a folder and New folder are in the "…" menu with their names.
- Narrow windows use touch sizes whatever the pointer: file "More", breadcrumbs, the sort control and other small controls are at least 44 px to hit.
- Tabs that run off the side fade at that edge, and the tab you are on is scrolled into view.
- A file or folder's More menu keeps everyday actions on top (Open, Details, Star, Share, Download, Move, Copy, Rename, Delete) and puts the rest under "Storage and protection". "Bring back" only shows when something is archived, "Ask for files" is in the share dialog, and Delete is red.
- The sidebar is five groups that open and close: Files, Photos, Sharing, Protect and Manage, each with its own colour. The page you are on has a filled pill and its icon takes the group's colour.
- One home for each thing: Search and Notifications are no longer sidebar links (use the search box and the bell), File requests is a tab of Sharing, and "Continue where you left off" is on Home only.
- The sidebar no longer shows a storage bar that was always full. It says how much is stored and links to Cost.
- Settings has one list and one page per item. Sign-in methods, Two-step policy, Email and Access tokens are pages of their own, the shortcut cards are gone, and old links to parts of the long page still land in the right place.
- Tab titles keep the name of your Drey on pages inside Settings, Photos, Places, Vault and Access review (for example "Storage · Sen Home").
- Home is filled in on first paint: the tiles, storage figures and recent files come with the page, and only "A memory" and "Pinned" load afterwards.
- Home has a "Getting started" list for the owner (add a passkey, set up email, keep deleted files, invite someone, make an album). It takes the place of tiles that have nothing to show yet, ticks steps off as they are done, goes away when all are done, and can be hidden.
- Clean up says "No exact copies found so far" while your storage is still being read, and only calls the list complete once reading has finished. Counts on its tabs are plain badges, shown when there is something to review.
- Folders show what is still loading: tiles shimmer until their preview is made, the header counts "Making previews: 310 of 973", the open folder's previews are made first, and tiles fill in without a reload.
- Library and Photos say when your storage was last checked, with "Check now". When new files turn up while a page is open, a quiet "New files found" banner offers Refresh instead of the page jumping.
- Opening a photo shows its small picture at once and fades to the sharp one. The previous and next photos are loaded ahead, so the arrow keys feel instant.
- Sign-in puts the password button first until someone has a passkey, then offers the passkey first. The password box has a show/hide control.
- The sign-in page has two sides: the form, centred, and the live drive scene. One logo, and Smart Organise as its own card with "Try it".
- `/login` goes to the sign-in page. Signed out, the "Nothing here" page offers one button: Sign in.
- The storage step of setup shows Amazon's own names beside the plain ones ("Bucket name", "Access key ID", "Secret access key") and has a "Where do I find these?" guide with links.
- Setup finds where your storage lives from its name. The region list only shows when that fails.
- A "Before you start" list in setup, and a page at `/setup/before` with the four things to have ready from Amazon and the permissions to copy.
- Setup ends on "Your files are being read" with a live count, then opens Home.
- One name everywhere for keeping deleted files: "Keep deleted files", with "Turn on".
- The name box in setup shows an example ("e.g. Biswas family"), and the sidebar no longer repeats "Drey" under the logo.
- Every page names its browser tab: the page, the open folder or the open file, followed by the name of this Drey.
- The share dialog shows the owner by name with their own initials, not "YO" for "You".
- Photos no longer files a new photo under the day it was uploaded while its date is still being read. Those photos wait in a "Being sorted" group with a count and the time left, then move to their month by themselves.
- The line above the photo grid says what is happening ("Making previews: 310 of 973 done") instead of only that some tiles have no thumbnail.
- Setup now picks up your time zone from the browser and shows it ("Your time zone: India time (IST) · Change"). A Drey set up before this takes the owner's zone on their next visit, and never replaces one that was chosen in Settings.
- The greeting on Home follows the clock of the person looking at it.
- Time zones are named in plain words ("India time (IST)") in the share dialog, setup and Settings. The Settings list can be searched and is grouped by part of the world, with this device's zone on top.
- A photo's Taken time is now the time on the camera's clock. It used to be moved by the gap between the server's time zone and yours (5 hours 30 minutes in India). Photos, Memories, Places, albums, date search and Smart Organise all read the same time. Photos already in the library are corrected on the next start; nothing is re-downloaded.
- Opening Smart Organise with sample files or from a storage folder could stop before loading when the page mounted twice.
