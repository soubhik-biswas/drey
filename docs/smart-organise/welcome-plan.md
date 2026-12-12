# Welcome screen: two doors, two living scenes

## Design list

New screens that need a design. Drey's existing pages are already designed and stay as they are.

| Screen | Design | Built |
| --- | --- | --- |
| First screen (setup welcome: drive and Smart Organise side by side) | Done, "Drey first screen" in Claude Design | Yes |
| Smart Organise: start, reading, plan, play, apply, applying, done, undone, error states | Done, in the "Drey first screen" project in Claude Design | Yes |
| Smart Organise: privacy page | Part of the Smart Organise design | No |
| Smart Organise result: "Set up your own drive" card (no account yet) | Part of the Smart Organise design | Yes |
| Main navigation entry for Smart Organise (signed-in users) | Small; follows the existing sidebar | No |

Status: the first screen and the Smart Organise screens are built from the approved design. The privacy page keeps its earlier layout.

## Problem

A new Drey install opens on one screen with one path: set up a drive, which needs an Amazon account and about five minutes. Smart Organise needs nothing, but this screen never shows it. A text link was tried and nobody would see it.

## Direction

- Two separate products, side by side on web and stacked on phones. They never share a headline.
- Less text, more product: each half is a live, touchable scene with a three-word headline, one button and one short line.
- First "wow" within 10 seconds: both scenes play once on arrival, then wait for the visitor to play with them.
- Fits without scrolling at 1280×720 and 390×844.

## The two halves

| | Drive (left, `h1`) | Organiser (right, `h2`) |
| --- | --- | --- |
| Headline | Yours to *keep*. | Tidy in *seconds*. |
| Button | Set up Drey | Try Smart Organise (phones: Try with sample photos) |
| Line | 5 minutes · Amazon account | No account · nothing uploaded |
| Scene | Photos fall into a gallery wall; one becomes a shared link | Sunflower pile of photo prints flies into four folder cards |
| Touch | Hover lifts a photo; click shares it ("Link copied") | Drag a print into a card, or press Sort or Space |

## Interaction

- The half under the pointer or keyboard focus widens to 56% on a spring and the other dims a little. Phones skip this.
- The pile leans gently toward the pointer, and prints near the pointer lift. Cards pull a dragged print in when it comes close, and their count bumps when it lands.
- After the first play, Sort and Replay buttons and the Space key run it again. A "Sorted in 4.4 s · sample photos" pill appears at the end, so the speed claim is honest.
- Each scene has a pause button (WCAG 2.2.2), stops when off screen or when the tab is hidden, and shows its finished state under reduced motion. Interactions still work without motion.
- Auto, Light and Dark theme control in the corner. Auto follows the system live.

## Engineering

- Organiser scene: a small canvas engine in `src/client/welcome/`, ported from the approved design (decision 28), with 90 painted prints and the real Colour story folders (Golden hour, Sky & sea, Night & moody, Screenshots): pointer lean, magnetic drag, Sort, Replay, Space, pause and visibility handling.
- Drive scene: the same painted prints fall into a gallery, six gather into an album and a "Link shared" pill springs up; hover lifts a photo and a click shows "Link copied".
- Scenes load after first paint (headline and buttons appear at once), are `aria-hidden`, and only move transform and opacity. Target 60 fps.
- `/organise?demo=1` opens straight into sample files, for the phone button. Phones cannot pick a real folder in any mobile browser today.

## Gaps this closes, found in review

1. Done: phones cannot organise real folders, so the phone button goes straight to sample photos.
2. Done: the scene's speed is labelled as sample photos, not presented as the visitor's result.
3. To do, with the Smart Organise design: the organiser's result screen gets "Want this for all your files? Set up your own drive" when no one is signed in, closing the loop back to setup.
4. To do: signed-in users only reach Smart Organise from a folder's More menu; add it to the main navigation.
5. Done: `/organise?demo=1` opens straight into the sample files.

## Verify

Typecheck, all tests, build; screenshots at 1440×900, 1280×720, 390×844 and 375×667 in light and dark; an FPS trace during the sort; reduced motion; keyboard-only pass; no console errors.

## Rejected

- A link under Set up Drey: invisible.
- Two cards under the drive's headline: mixes two products.
- A tab switch between them: hides one door behind a click.
