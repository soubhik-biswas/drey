# Drey

A drive for files, photos and videos, kept in an Amazon S3 bucket you own. You install it yourself, invite people, and share any bucket, folder or file with a role and an end date.

A drey is a squirrel's nest.

## How it works

1. **Files go straight to your bucket.** Uploads and downloads use signed S3 addresses, so files never pass through the Drey server. Large files upload in parts and resume after a dropped connection.
2. **Real paths, rebuildable index.** `Photos/2026/goa.jpg` in Drey is `Photos/2026/goa.jpg` in S3. The database only indexes the bucket, so you can delete the index and rebuild it from the bucket.
3. **No limits of its own.** Any file type, any number of files, any size S3 accepts.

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
- **Library:** grid and list views, real S3 paths in the breadcrumbs, new folders, upload files or whole folders (button or drag and drop), conflict choices that compare both files (replace, keep both, skip, or the same for every clash), pause and resume, move, copy to another folder (server-side, so nothing passes through your device; name clashes become "name (copy).ext"), rename, delete with Undo for a few seconds when versioning is on, zip download straight from S3, a Recent list, a details panel, Glacier restore, and states for loading, empty and unreachable buckets (with the AWS error code and the last good scan).
- **Viewing:** photos as resized previews (download gets the original) with date taken, camera and size from EXIF, previous/next with arrow keys and "14 of 312"; video and audio streamed from S3 with length and format from ffprobe; PDFs, text and code; older versions; and file details plus download for everything else.
- **Starred:** star any file or folder from its menu, the details panel or the viewer (or press S), then find them all on the Starred page, sorted by when you starred them, name or last change. Stars are per person and follow files when they move.
- **Photos:** every photo and video you can see, by date taken, filtered by kind and bucket, with a year jump.
- **Sharing:** invite by email or make a link, Viewer / Uploader / Editor (Uploader for folders only), end-date presets, optional link password, downloads on or off per link, extend, pause and resume a link without changing its address, stop, resend invite, last-used time, view and download counts for each link, and reminder emails 3 days before access ends.
- **Search:** by name and path, filtered by bucket, type, date and shared or not. The Search add-on also reads the words inside PDFs (with page numbers), Word, PowerPoint, OpenDocument, spreadsheets and text files, and text in photos when `tesseract` is installed.
- **Recently deleted:** deletes leave S3 delete markers; with versioning on, see who deleted what and when it's gone for good (from your lifecycle rules), restore or delete forever one at a time or in bulk, restore older versions of overwritten files, and see folder deletes as one group.
- **Owner admin:** People (guests, status, sign-in method, pending invites, reset links, remove), Activity (who, what, where, from web, phone, link, API token or worker, with a date range of today, 7 days, 30 days or all time, and a CSV export of that range), Settings (name, time zone, email, sign-in rules, session length, API tokens), Storage (checks, scan interval, scan now, rebuild, credentials, thumbnail disk use, disconnect), Add-ons.
- **Accounts:** password, passkeys (WebAuthn) and email sign-in links for owner and guests; the owner can require passkeys. A sign-in link works once for 15 minutes, is stored only as a hash, and is limited to 3 requests per email and 10 per address every 15 minutes. The answer is the same whether or not the email has an account, and accounts that must use a passkey get a reminder email instead of a link. The owner can turn links off in Settings → Sign-in methods. Account › Devices lists every signed-in browser or tool with when it was last active, and signs out one device or every device but this one.
- **Phone:** installable PWA, photo backup into a device folder and year/month folders that skips files already backed up, and the system share sheet ("Share to Drey").
- **Scripts:** scoped API tokens (for example Uploader on `Backups/` only) that use the same `/api/v1` as the app.

## Design

The interface follows the Drey design in [`design/`](design/): stage boards for every screen, and a handoff kit in [`design/handoff/`](design/handoff/README.md) with tokens, the Tailwind theme, motion specs, icons and brand assets.

- **Styles:** Tailwind CSS v4 with the design tokens in `src/styles/` (day and night). Night follows the system; Account › Appearance has an Auto / Light / Dark switch.
- **Components:** the shared kit is in `src/components/ui/`, built on Base UI. Screens use it instead of their own buttons, fields or dialogs.
- **Type:** Inter for the interface, Kalam for empty states and the mascot.
- **Motion:** GSAP helpers in `src/client/motion.ts`. Every animation checks the system's reduced-motion setting and settles within 120 ms when it is on.
- **Dates:** the helpers in `src/client/format.ts`, for example "Saturday, 26 September 2026 · 10:00 PM".

Boards for features the app doesn't have yet (albums, tags, notifications, cost, vault and others) are not built.

## Run it locally

Needs Node 24 or newer (Drey uses Node's built-in SQLite).

```sh
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000 and follow setup. You need a real S3 bucket and a key with the [IAM policy in docs/iam-policy.md](docs/iam-policy.md). Setup adds the CORS rule for `DREY_PUBLIC_URL` (for local work, `http://localhost:3000`).

Optional tools on the server: `ffmpeg` for video posters, `pdftoppm` and `pdftotext` (poppler-utils) for PDF thumbnails and PDF search.

## Self-host with Docker

```sh
cd deploy
cp .env.example .env    # set DREY_DOMAIN and DREY_PUBLIC_URL
docker compose up -d
```

Caddy gets an HTTPS certificate for your domain. Open the address, create the owner account and connect your bucket. The database, thumbnails and generated secret live in the `drey-data` volume; back it up to keep shares and guest accounts. Files themselves are only ever in S3.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `DREY_PUBLIC_URL` | taken from the request | The address people use. Used for invite links, passkeys and the CORS rule |
| `DREY_DATA_DIR` | `./data` | Database, thumbnails and the generated secret |
| `DREY_SECRET` | generated | Encrypts stored AWS secrets and signs link unlocks. Keep it if you move servers |
| `SMTP_URL`, `SMTP_FROM` | off | Send invite and reset emails, and turn on "Email me a sign-in link". Without them, Drey shows the link to copy and hides email sign-in. A mail server saved in Settings → Email takes over from these |
| `DREY_THUMBNAILS` | `on` | `off` stops thumbnail work on small machines |
| `DREY_SCAN_EVERY_HOURS` | `6` | How often the worker re-reads each bucket to catch changes made outside Drey. `0` turns it off |
| `DREY_WORKER` | `on` | `off` stops all background work in this process |

## Command line

```sh
npm run drey -- reset-password [email]   # one-time reset link; the owner when no email is given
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
| Domain logic | `src/lib/`: auth, access rules, buckets and checks, indexer, uploads, file operations, shares, search, deleted files, thumbnails, worker |
| Database | SQLite through `node:sqlite`, schema in `src/lib/db.ts` |
| Background worker | Started from `src/instrumentation.ts`: periodic scans, thumbnails and video posters, text extraction for search, cleanup |
| Browser upload engine | `src/client/uploader.ts`: single signed PUT up to 32 MB, otherwise multipart with 4 parts at a time, retries, and resume after a reload |
| Pages | `src/app/`; owner-only pages sit under `(owner)` and are checked on the server |

Security notes: sessions are random tokens stored hashed; passwords use scrypt; AWS secrets are encrypted with AES-256-GCM; write requests from other sites are refused; uploads that must not overwrite use S3 conditional writes (`If-None-Match: *`), so an uploader can't replace a file even in a race.

## Tests

```sh
npm test
```

The tests run every flow against an in-memory fake of S3 (`tests/fake-s3.ts`) that behaves like versioned S3: delete markers, conditional writes, multipart uploads and paged listings.

## Questions

**What does it cost?** Drey is free. You pay Amazon for storage and transfer in your own AWS account, and for wherever you run it.

**What if I lose the database?** Your files are safe in the bucket. Connect it again and Drey re-indexes it. Shares and guest accounts live in the database, so back it up if you want to keep them.

**Can I keep using the bucket with other tools?** Yes. Files keep their real paths. Changes made outside Drey show up when you open the folder, and everywhere after the next scan.

**Other S3-compatible storage?** Not yet. Amazon S3 only.

**Can I get deleted files back?** If versioning is on, deleted files stay in Recently deleted until your lifecycle rules remove them. Setup checks this for you.

## License

AGPL-3.0
