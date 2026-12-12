# Changelog

## Unreleased

### Added

- Smart Organise at `/organise`: tidy any folder in the browser with no account or setup. Recipes, rules in plain words, a visual rule editor, an animated preview of every move, Move or Copy, and one-click undo that survives a closed tab. Nothing is deleted or replaced.
- On-device photo sense for rules: exact copies, similar shots of the same moment (the best one stays), blurry photos and colour.
- Rules save as a file or share as a link that never sends them to a server.
- A 9:16 video of the sort to save and share.
- Organise this folder, in a library folder's More menu, sorts files in your storage with the photo analysis Drey already has.
- A read-only `GET /api/v1/organise/facts` that lists a folder's files with the facts rules need.
- Feature flags through `NEXT_PUBLIC_DREY_FLAGS`.
- A new first screen for fresh installs: your own drive and Smart Organise side by side, each as a scene you can play with (hover, click to share, drag photos into folders, Sort, Replay, pause). Phones stack them and go straight to sample photos.
- `/organise?demo=1` opens Smart Organise with sample files.

### Fixed

- Opening Smart Organise with sample files or from a storage folder could stop before loading when the page mounted twice.
