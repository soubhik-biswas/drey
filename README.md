# Drey

A drive for files, photos and videos, kept in storage you own. You install it yourself, invite people, and share any bucket, folder or file with a role and an end date.

A drey is a squirrel's nest.

## How it works

1. **Files go straight to your bucket.** Uploads and downloads use signed storage addresses, so files never pass through the Drey server. Large files upload in parts and resume after a dropped connection.
2. **Real paths, rebuildable index.** `Photos/2026/goa.jpg` in Drey is `Photos/2026/goa.jpg` in your storage. The database only indexes the bucket, so you can delete the index and rebuild it from the bucket.
3. **No limits of its own.** Any file type, any number of files, any size your storage accepts.

## Sharing

Share a whole bucket, one folder or a single file. Invite a guest by email or make a link. Every share ends on a date; extend or stop it any time.

| Role | Can |
| --- | --- |
| Viewer | See and download |
| Uploader | See, and add files. Can't replace, rename, move or delete anything |
| Editor | See, add, rename, move and delete |

Links can have a password. Guests set a password once when they accept an invite. The owner can send any guest a password reset link from People.

## What's in it

- **Setup:** owner account, connect a bucket (access key or instance role), bucket checks (permissions, multipart uploads, encryption, browser access via CORS, versioning) with one-click fixes, then a first index you can watch.
- **Home:** Drey opens on a greeting that changes with the time of day and the day of the week, and stays the same through one part of one day. Under it is a strip of up to four pictures from your newest album, or from the folder photos were last added to when you have no album yet; it opens that album or folder. Quick actions follow: Upload, New album and, for people who can share, Share a folder, which lists your top folders to pick from and then asks who gets it and for how long. Below them are tiles for files opened lately, starred items, a memory from this day in earlier years, one suggestion drawn from your own files (a share or link ending this week, duplicate copies and the space they take, or for a guest their own access ending soon) and, for the owner, how much is stored and what it costs a month. Customise Home shows, hides and reorders everything under the greeting, the picture strip and the quick actions included; the layout is kept per person on the server, so it is the same on every device, and Reset brings back the standard one.
- **Library:** grid and list views, sorted by name, last change, date taken or size, either way round (the Name, Size and Date headings of the list sort too, and an order other than A to Z stays in the address, so a reload, Back or a copied address shows the same list), real storage paths in the breadcrumbs, new folders, upload files or whole folders (button or drag and drop), conflict choices that compare both files (replace, keep both, skip, or the same for every clash), pause and resume, move, copy to another folder (server-side, so nothing passes through your device; name clashes become "name (copy).ext"), rename right where the name is (F2, or Rename in the menu; Enter saves, Esc keeps the old name, and a name that is already taken says so), delete with Undo when versioning is on (a folder with more than 100 files, or any folder with files when deleted files are not kept, asks you to type its name first), zip download straight from storage, a Recent list, a details panel, and states for loading, empty and unreachable buckets (with the storage's error code and the last good scan). Select several things at once: Shift-click takes a run, Ctrl-click (Cmd-click on a Mac) adds or removes one without opening it, dragging the mouse from an empty spot draws a box around the ones you want, Ctrl+A, Cmd+A or the tick box at the top of the list takes everything shown, and Esc clears the selection. A selection can be starred or unstarred in one go, and its files tagged together. A right-click on a file or folder, or a press held for half a second on a touch screen, opens the same menu as its More button (Shift with a right-click keeps the browser's own menu). With a mouse, people who can change files drag one file or the whole selection onto a folder, or onto a folder in the breadcrumbs, to move it there; files dragged in from your computer upload into the folder under the pointer. Every kind of file has a badge with its own colour and shape (photo, video, document, audio, archive and everything else), and a video or document that has a preview keeps a small badge on it. In the grid, a folder's card shows up to four of its newest photos, and moves through up to six while the mouse is over it; a folder with no photos shows the kinds of file inside. Colour and emoji in a folder's menu lets anyone who can change files there give it one of five colours (blue, amber, green, violet, teal) and one emoji, which everyone who can see the folder sees, in the grid and in the list, and which stay with it when it is moved or renamed in Drey. A tray at the bottom of the screen lists uploads next to the other work in progress (previews being made, a folder being checked, storage being read) and keeps Undo for a move or a delete for five minutes, with the time it runs out, after the short notice has gone.
- **Viewing:** photos as resized previews (download gets the original) with date taken, camera and size from EXIF, previous/next with arrow keys and "14 of 312"; a picture opens by growing out of its tile and goes back into it when closed; video and audio streamed from storage with length and format from ffprobe; PDFs, text and code; CSV and TSV files as a table, with a switch to the plain text; older versions; Copy path, and History for the owner (it says why when the storage doesn't keep versions); and file details plus download for everything else.
- **Editing:** text, code and Markdown files up to 2 MB edit in the viewer (Markdown has Write, Side by side and Preview), save on their own or with Cmd/Ctrl+S, and each save is a new version; a change made elsewhere in the meantime asks whether to load it or keep yours. Where the storage keeps no history, the editor says that Save replaces the file, and Save as a copy puts your changes in a new file beside it. Pictures (JPEG, PNG, WebP, AVIF, TIFF) can be cropped, turned, flipped and adjusted for brightness, contrast and warmth, then saved as "name (edited).ext" or over the original as a new version. Zip files open as a folder tree, and each file inside has Download this file and Copy path in its More options; a download fetches only that file, not the whole zip. A zip can also be unpacked into a folder in your storage, with live progress and a Stop button, a choice for names already taken (keep both, skip, or replace), and a way to finish a run that was interrupted. Zips with more than 20,000 files, more than `DREY_UNPACK_MAX_GB` in all, or built to expand far beyond their size are refused, and unsafe paths are left out and listed.
- **Tags and smart folders:** coloured tags per bucket, shown on rows, tiles and in the viewer, that follow files through moves and renames. Tags can also be made on the Tags page; making, renaming, recolouring, deleting and adding tags show in Activity with their own filter. Search results and Photos show tag chips, and Photos filters by tag. Smart folders gather files by tag, type, name, recent change, size and where they are (anywhere you have access to, or inside one folder, which the rule follows when the folder moves).
- **Starred:** star any file or folder from its menu, the details panel or the viewer (or press S), then find them all on the Starred page, sorted by when you starred them, name or last change. Stars are per person and follow files when they move.
- **Photos:** every photo and video you can see, by date taken, filtered by kind and bucket, with a year jump. Photo search by name, dates, camera, bucket, folder and kind. Select photos in the timeline or a search to add them to an album, or turn a search into a new album. Memories and an "On this day" card on Home: play any memory as a slideshow (arrow keys, Home and End to move, K or Space to pause), hide a memory, or turn memories off for yourself. Places groups photos and videos with a saved location into places about a kilometre across, named after the nearest town ("Kolkata, India", or "Near Contai, India" when the town is more than 10 km away). The town comes from a list kept inside Drey, so a photo's location is never sent anywhere to be looked up. A place more than 50 km from any listed town is named after its folder, or after its position on the map, and says so. Two places in the same town also carry their folder's name. The owner can rename or hide a place, and the owner can remove the location from a place's photos (each is saved again without it, and the original stays as an earlier version, so versions must be on).
- **Albums:** put photos and videos in order without copying them (drag them, or use Space and the arrow keys), pick a cover, sort albums, and hide the ones you don't need with Undo. Share an album by link with an end date, password, view-only mode, pause and open counts, or let link visitors add photos: they give their name, and their photos and videos upload into a folder you pick (`Albums/<album name>` by default) and join the album with their name and note on them. Albums can also be shared with named people by email, each with a Can add photos switch; they see the photos but never the paths behind them. The owner can turn adding off, remove one person's photos and stop them adding more. When the guest upload cap is on, what people add counts toward it. The public album has a grid, a slideshow and a viewer.
- **Clean up (owner):** exact copies (same size and content), look-alike photos (a 64-bit difference hash per photo, grouped when at most 5 bits differ, keeping the sharpest), blurry photos (low variance of a Laplacian over a 480 px greyscale copy), screenshots (by name, folder, or PNG and WebP pictures the size of a common screen), big videos (over a size you pick from 50 MB to 2 GB, which is remembered, biggest first with length, size and date) and files above a chosen size. On a phone the Delete button sits in a tray at the bottom of the screen. Deleting more than the protection limit asks for the typed confirmation first. Look-alikes and blurry photos are worked out from thumbnails, so with `DREY_THUMBNAILS=off` they only cover photos read before it was turned off.
- **Vaults (owner):** folders whose files and file names are encrypted in the browser before upload, so neither Drey nor your storage provider ever sees them. Unlock with a passphrase or the recovery kit; a vault locks after 5 minutes idle (15 with "keep open") or when you leave the page. Files in a vault can be renamed, and the new name is encrypted on your device too. The recovery kit alone can open a vault file copied out of storage (Vault › Open a file with only the recovery kit). Changing the passphrase only re-locks the vault key, so every file keeps opening, and offers a new recovery kit. Files added before vault files carried their own lock are re-encrypted in the browser the next time the vault is unlocked, with progress, pause and pick-up-where-it-left-off; after a new kit, Drey rewrites each file's lock inside storage so the new kit opens it. Losing both the passphrase and the kit means nobody can open the files.
- **Sharing:** invite by email or make a link, Viewer / Uploader / Editor (Uploader for folders only), the folder picked from a list of your folders when you invite someone from People or share with a group (no path to type), end-date presets, optional link password, downloads on or off per link, extend, pause and resume a link without changing its address, stop, resend invite, Copy invite link for an invite that has not been accepted yet (an invite link works for 7 days), last-used time, view and download counts for each link, and reminder emails 3 days before access ends. File request links let anyone send files into a folder without seeing what's there, with an optional heading, note, end date, password, size limit per file, total size cap and a subfolder per sender; a new request starts at 5 GB a file and 50 GB in all, which you can change. Visitors see how much room is left, and the owner can change the password, size limits and end date afterwards (a new password signs out anyone who used the old one). People who hit something they can't open can ask for access, and the owner says yes or no from an inbox. Visitors can report a link; the owner can pause or end it from Reports. The owner can block an address or a range, or the sender of a report, from public links, shared albums, file requests, reports and access requests; signing in is never blocked.
- **Archive and Deep freeze:** move files you rarely open to a cheaper storage class from their menu. The sheet shows the monthly cost, how long getting a file back takes and the minimum-days charge. Bring back offers speeds with a ready time and cost, and can email you when the copy is ready. A folder can have a rule that moves its files to Archive or Deep freeze a set number of days after they're added or changed; your storage does the moving, and Drey writes the rule into the bucket's lifecycle configuration next to any rules you already have. Whole folders can be brought back at once, with the file counts, sizes and cost per speed, and locked until a date. The owner can lock a file or folder until a date (Object Lock), and nothing can delete, move or change it until then. Only the owner can move or bring back files, since both cost money; a guest can ask the owner to bring a file back, or (as an editor) to move files to Archive or Deep freeze, and the request waits for the owner's OK. Each request shows the file count, size and estimated cost; asking twice merges into one request, and each guest can have 20 open and make 50 a day. The guest sees that the request is waiting, with when they asked, and can cancel it until the owner decides; they get a notification and an email with the answer. Pending moves is its own page (in the owner's sidebar, tablet rail, phone More sheet and command palette, with a count of what's waiting; Safety net shows a short summary that links to it). It lists those requests, folder rules with what's due, bring-backs on their way (storage has no way to cancel a bring-back once it starts) and big deletions waiting for an OK. The folder header's More menu has the folder's rule, bring-back and lock.
- **Notifications:** a bell with an unread count for uploads into what you shared, accepted invites, new shares, shares ending within a day, access requests, budget warnings, paused big deletions, storage moves waiting for an OK and storage that can't be reached. Photos and videos added to a shared album, by link or by a named person, make one notification per batch, whose count rises with later adds and which gets the contributor's note when they finish. New items slide in while it's open. The Sharing item in the navigation shows how many access requests and reports are open. A Requests tab answers access requests in place, showing the role and end date first. Each kind can be turned off on Account, or also sent by email when email is set up: at most one email an hour per kind, with bursts gathered into one message, and quiet hours that hold ordinary emails (storage problems and paused big deletions still go out). Under More options the owner can mute a folder, or always show updates for it even for kinds that are turned off; the closest folder wins, urgent notices still get through, and the setting follows the folder when it is moved or renamed in Drey. Each drive and Shared with me show "Continue where you left off".
- **Search:** by name and path, filtered by bucket, type, date and shared or not. The Search add-on also reads the words inside PDFs (with page numbers), Word, PowerPoint, OpenDocument, spreadsheets and text files, and text in photos when `tesseract` is installed.
- **Recently deleted:** deletes leave delete markers in storage; with versioning on, see who deleted what and when it's gone for good (from your lifecycle rules), restore or delete forever one at a time or in bulk, restore older versions of overwritten files, and see folder deletes as one group.
- **Owner admin:** People (guests, status, sign-in method, pending invites, reset links, remove), Activity (who, what, where, from web, phone, link, API token or worker, with a date range of today, 7 days, 30 days or all time, and a CSV export of that range), Settings (name, time zone, email, sign-in rules, session length, API tokens), Storage (checks, scan interval, scan now, rebuild, credentials, thumbnail disk use, disconnect), Add-ons. The foot of the owner's sidebar, and the More sheet on a phone, shows how much is stored and where, says when storage can't be reached, and opens Cost. Groups of guests to share with in one go. Access review lists every person, link and token that can reach your files, to keep or end each one, with a reminder when a review is due; a review can be put off until tomorrow, next week or next month, and each public link shows how often it was opened. Cost estimates the monthly bill per storage class from a dated price list for every region the setup offers, adds this month's data sent through links, bring-backs and requests from Drey's own counts, and can show everything in another currency at a rate you enter (Drey never looks rates up). Budget and cost guards set a monthly budget with warnings at 80% and 100%, and optional guards: pause large uploads, and large downloads and views through links, while over budget, ask before an expensive bring-back from Deep freeze, and cap what each guest, upload link, file request or shared album adds in a month. Protection asks you to type a phrase before deleting more than a set number of files or gigabytes, and pauses a deletion of more than 200 files by a guest or an editing link (you can change the number) until you let it go ahead or stop it. With version history on, the first files (as many as the limit, at most 1,000) go to Recently deleted straight away and stopping brings them back with their tags, stars and album places; if storage refuses some of them, the ones that did go are still counted and brought back. Without version history, nothing is deleted while it waits. Both sides get a notification, and an email when email is set up. Prices for every region the setup offers come from the storage provider's published price list (21 November 2026); a region missing from it is priced as N. Virginia, and the Cost page and storage sheet say "estimated from N. Virginia". Safety net copies the database on demand and nightly, optionally into the bucket under `.drey/backups/`, and runs a rebuild drill. Webhooks send signed (HMAC-SHA256) events for uploads, deletes, shares and sign-ins, retry for about a day and keep a delivery log. Status checks the database, disk space, the worker and each bucket every minute. About shows the version, the Node.js version, a Source link when `package.json` names a repository, whether a newer version is out when `DREY_UPDATE_URL` is set, and Update now or Tonight at 2:00 AM when `DREY_UPDATE_COMMAND` is set.
- **Accounts:** password, passkeys (WebAuthn) and email sign-in links for owner and guests; the owner can require passkeys. Someone who has to sign in first lands on the page they asked for afterwards. Two-step sign-in with an authenticator app, 10 single-use recovery codes and "trust this computer for 30 days". Setup shows a QR code next to the secret, and the recovery codes can be printed. The owner can require two-step for themselves, editors or everyone, with a grace period, have Drey email reminders to people who still need it before their deadline, and exempt one person. A sign-in link works once for 15 minutes, is stored only as a hash, and is limited to 3 requests per email and 10 per address every 15 minutes. The answer is the same whether or not the email has an account, and accounts that must use a passkey get a reminder email instead of a link. Links only turn on when `DREY_PUBLIC_URL` is set, so the address in the email never comes from the request. The owner can turn links off in Settings → Sign-in methods. Account › Devices lists every signed-in browser or tool with when it was last active, how it signed in (password, passkey, email link, with or without a code), and signs out one device or every device but this one.
- **Phone:** installable PWA, photo backup into a device folder and year/month folders that skips files already backed up, and the system share sheet ("Share to Drey").
- **Scripts:** scoped API tokens (for example Uploader on `Backups/` only) that use the same `/api/v1` as the app.

## Keyboard

Press **?** on any page inside Drey for the list of shortcuts that work there; Keyboard shortcuts in the account menu opens the same list. Ctrl is Cmd on a Mac.

| Where | Key | Does |
| --- | --- | --- |
| Everywhere | Ctrl+K | Search files or go to a page |
| Everywhere | ? | Show or hide the list of shortcuts |
| Everywhere | Esc | Close a menu, a panel or the list |
| Library | S | Star or unstar the file or folder in focus |
| Library | Shift-click | Select a run of files |
| Library | Ctrl-click | Add or remove one without opening it |
| Library | Ctrl+A | Select everything shown |
| Library | Esc | Clear the selection |
| Library | F2 | Rename the file or folder in focus |
| File viewer | Left, Right | Previous file, next file |
| File viewer | S | Star or unstar this file |
| File viewer | Ctrl+S | Save a text file you are editing |
| File viewer | Arrow keys | Move the crop area while cropping; with Shift, resize it |
| Album, Memories | Left, Right | Previous photo, next photo |
| Album, Memories | Home, End | First or last photo |
| Album, Memories | Space, K | Play or pause the slideshow |
| Album, Memories | Esc | Close the photo |
| Album | Space, Enter | Pick up or drop a photo while arranging |
| Album | Arrow keys | Move the photo you picked up; Esc puts it back |
| Photos | Esc | Stop selecting |
| Starred | S | Unstar the item in focus |

## Smart Organise

Tidy any folder in the browser at `/organise`, with no account and no setup. Choose a folder on your computer (or try the sample photos), pick a recipe or describe a rule in plain words ("put screenshots in their own folder"), see every destination folder with its exact count, watch the sort play, then move or copy. Nothing is deleted or replaced, and one click puts everything back, even after the tab was closed.

- **Rules:** each rule is which files and the folder they go to: a named folder, one folder per month, or one per colour. Rules run top to bottom and the first match wins; drag them or use the arrow keys to reorder. Recipes: Downloads clean-up, Photo clean-up, Colour story, By year and month, Photographer, Student, Creator and Freelancer. "Describe it" turns a sentence into a rule on the device, with no AI service and no network.
- **Photo sense, on this device:** exact copies by size and then content hash, moved to a Duplicates folder and never deleted; colour by a saturation-weighted hue reading; similar shots and blurry photos when a described rule asks for them.
- **Safe by design:** a journal in IndexedDB records every step before it happens. A move the tab closed on is put back on the next visit and can be resumed. A name already taken becomes `name (1).jpg`. Files that can't be moved are listed with the reason while the rest carry on.
- **Show it off:** the sort plays as an animation, and a 9:16 reel of it can be saved. File names never appear in it.
- **Inside Drey:** a folder's More menu has Organise this folder. It sorts files in your storage with Drey's own move and copy actions, using what Drey already knows about the files, so nothing is downloaded to be sorted.

Chrome and Edge on a computer can sort a real folder; Safari, Firefox and phones sort the sample photos. Turn it off with `NEXT_PUBLIC_DREY_FLAGS=-organise`. The research, decisions and design are in [`docs/smart-organise/`](docs/smart-organise/), and how to use it is in [the guide](docs/smart-organise/guide.md). Browser tests: `npm run test:e2e` (first run: `npx playwright install chromium`).

## Design

The interface follows the Drey design in [`design/`](design/): stage boards for every screen, and a handoff kit in [`design/handoff/`](design/handoff/README.md) with tokens, the Tailwind theme, motion specs, icons and brand assets.

- **Styles:** Tailwind CSS v4 with the design tokens in `src/styles/` (day and night). Night follows the system; Account › Appearance has an Auto / Light / Dark switch.
- **Components:** the shared kit is in `src/components/ui/`, built on Base UI. Screens use it instead of their own buttons, fields or dialogs.
- **Type:** Inter for the interface, Kalam for empty states and the mascot.
- **Colour:** the five groups in the sidebar (files, photos, sharing, protection, managing) each have a colour, used for their icons and for the drawing on an empty page. File-type badges have a colour and a shape each, so they can be told apart without colour. Green always means shared and red means ended or gone wrong.
- **Motion:** GSAP helpers in `src/client/motion.ts`. Cards and tiles lift a little under the pointer, thumbnails fade in as they load, a folder's first screenful rises in, and menus and dialogs leave faster than they arrive. Every animation checks the system's reduced-motion setting and settles within 120 ms when it is on; folder cards then stop moving through their photos, and the page jumps to a section instead of gliding.
- **Dates:** the helpers in `src/client/format.ts`, for example "Saturday, 26 September 2026 · 10:00 PM".

Everything on the boards is built except the parts that need an outside service: face recognition and matching photos by what is in them in Photos, the office document editor, the map view in Places (place cards stand in for it), and phone push notifications (notification settings have no Phone column).

## Run it locally

Needs Node 24 or newer (Drey uses Node's built-in SQLite).

```sh
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and follow setup. You need a real Amazon S3 bucket and a key with the [IAM policy in docs/iam-policy.md](docs/iam-policy.md), or a Cloudflare R2 bucket and an API token ([docs/cloudflare-r2.md](docs/cloudflare-r2.md)). Setup adds the CORS rule for `DREY_PUBLIC_URL` (for local work, `http://localhost:3000`).

Optional tools on the server: `ffmpeg` for video posters, `pdftoppm` and `pdftotext` (poppler-utils) for PDF thumbnails and PDF search, and `tesseract` (the package `tesseract-ocr`) for text in photos. The Docker image includes all of them. Settings › General shows which ones Drey found and how to add a missing one.

## Self-host with Docker

```sh
cd deploy
cp .env.example .env    # set DREY_DOMAIN and DREY_PUBLIC_URL
docker compose up -d
```

Caddy gets an HTTPS certificate for your domain. Open the address, create the owner account and connect your bucket. The database, thumbnails and generated secret live in the `drey-data` volume; back it up to keep shares and guest accounts. Files themselves are only ever in your bucket.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `DREY_PUBLIC_URL` | taken from the request | The address people use. Used for invite links, passkeys and the CORS rule. Email sign-in links stay off until it is set |
| `DREY_DATA_DIR` | `./data` | Database, thumbnails and the generated secret |
| `DREY_DB_FILE` | `<data dir>/drey.db` | Puts the database file somewhere else |
| `DREY_SECRET` | generated | Encrypts stored AWS secrets and signs link unlocks. Keep it if you move servers |
| `SMTP_URL`, `SMTP_FROM` | off, `Drey <no-reply@your domain>` | Send invites, resets, sign-in links, reminders, notification emails, budget warnings and "ready" emails, for example `smtps://user:pass@smtp.example.com:465`. Without them, Drey shows links to copy and hides email sign-in. A mail server saved in Settings → Email takes over from these |
| `DREY_UPDATE_URL` | off | A release address that returns JSON with `version` or `tag_name` (GitHub's releases API works). About then says when a newer version is out |
| `DREY_UPDATE_COMMAND` | off | A shell command that updates this install, for example `git pull && npm install && npm run build && systemctl restart drey`. About then offers Update now and Tonight at 2:00 AM (in Drey's time zone). Only the owner can start it, one run at a time, with the output shown and logged in Activity. It runs for up to 30 minutes |
| `DREY_UNPACK_MAX_GB` | `100` | The most a zip may unpack into, in total, when someone uses Unpack into a folder. Zips over 20,000 files, or built to expand far beyond their size, are refused |
| `DREY_VAULT_LOCK_FETCHES`, `DREY_VAULT_FILE_FETCHES` | `30`, `600` | How many times in 10 minutes one vault's lock and its file list or file links can be fetched before Drey asks to wait |
| `DREY_CSP` | `report` | The content security policy, the rule list that tells a browser what a page may load. `report` blocks nothing and only lists in the browser console what the policy would have stopped; `enforce` applies it; `off` sends none |
| `DREY_ALLOW_PRIVATE_WEBHOOKS` | off | Webhooks refuse addresses inside your own network (localhost, 10.x, 192.168.x and the like). `1`, `true`, `yes` or `on` allows them |
| `DREY_BUILD_COMMIT`, `DREY_BUILD_TIME` | none | Shown on About so you know which build is running. `SOURCE_COMMIT` works in place of `DREY_BUILD_COMMIT` |
| `DREY_THUMBNAILS` | `on` | `off` stops thumbnail work on small machines. Drey then reads only the first 256 KB of each photo for its date, camera and location, and stops working out look-alikes and blurry photos |
| `DREY_SCAN_EVERY_HOURS` | `6` | How often the worker re-reads each bucket to catch changes made outside Drey. `0` turns it off |
| `DREY_WORKER` | `on` | `off` stops all background work in this process |

## Command line

```sh
npm run drey -- reset-password [email]   # one-time reset link; the owner when no email is given
npm run drey -- two-step-off [email]     # turn off two-step sign-in for a locked-out account
npm run drey -- rebuild-index [bucket]   # re-read every object
npm run drey -- buckets                  # list connected buckets
```

In Docker: `docker compose exec drey npm run drey -- reset-password`.

Scripts can call the API with a token made in Settings → API tokens:

```sh
curl -H "Authorization: Bearer drey_…" "https://drive.example.com/api/v1/list?bucket=1&prefix=Backups/"
```

## How it's built

One Next.js app (App Router, TypeScript).

| Part | Where |
| --- | --- |
| API (`/api/v1/…`) | `src/server/` with a small router; handlers in `src/server/routes/` |
| Domain logic | `src/lib/`: auth, access rules, buckets and checks, indexer, uploads, file operations, shares, search, deleted files, thumbnails, storage classes, cost, webhooks, worker |
| Database | SQLite through `node:sqlite`, schema in `src/lib/db.ts` |
| Background worker | Started from `src/instrumentation.ts`: periodic scans, thumbnails and video posters, text extraction for search, cleanup |
| Browser upload engine | `src/client/uploader.ts`: single signed PUT up to 32 MB, otherwise multipart with 4 parts at a time, retries, and resume after a reload |
| Pages | `src/app/`; owner-only pages sit under `(owner)` and are checked on the server |

Security notes: every page is sent with a content security policy (only Drey's own scripts run; pictures, video and uploads may reach your storage) and, on the HTTPS address you chose, a header that keeps browsers on HTTPS for 180 days; sessions are random tokens stored hashed; passwords use scrypt; AWS secrets are encrypted with AES-256-GCM; write requests from other sites are refused; uploads that must not overwrite use S3 conditional writes (`If-None-Match: *`), so an uploader can't replace a file even in a race.

## Tests

```sh
npm test
```

The tests run every flow against an in-memory fake of S3 (`tests/fake-s3.ts`) that behaves like versioned S3: delete markers, conditional writes, multipart uploads and paged listings.

## Questions

**What does it cost?** Drey is free. You pay Amazon or Cloudflare for storage and transfer in your own account, and for wherever you run it.

**What if I lose the database?** Your files are safe in the bucket. Connect it again and Drey re-indexes it. Shares and guest accounts live in the database, so back it up if you want to keep them.

**Can I keep using the bucket with other tools?** Yes. Files keep their real paths. Changes made outside Drey show up when you open the folder, and everywhere after the next scan.

**Other S3-compatible storage?** Amazon S3 and Cloudflare R2. R2 has no versioning, Archive or locks, so those parts of Drey are off there; [docs/cloudflare-r2.md](docs/cloudflare-r2.md) has the details and how to move a bucket from S3 to R2 without losing tags, albums or shares.

**Can I get deleted files back?** If versioning is on, deleted files stay in Recently deleted until your lifecycle rules remove them. Setup checks this for you.

## License

AGPL-3.0

## Credits

Town names in Places come from [GeoNames](https://www.geonames.org) (towns of more than 15,000 people, downloaded on 14 December 2026), used under the [Creative Commons Attribution 4.0 licence](https://creativecommons.org/licenses/by/4.0/). To refresh the list, unpack `cities15000.zip` from the GeoNames download page and run `npx tsx scripts/make-towns.ts <path to cities15000.txt>`.
