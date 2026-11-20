# Drey design handoff

Everything here is generated from the design kit, the same source as the boards in the Drey design canvas. If a value looks wrong, fix it in the kit and regenerate rather than editing these files by hand.

## What is where

| Folder | Contents |
|---|---|
| `tokens/tokens.css` | Every token as a CSS variable: colour (day and night), type, space, radius, depth, motion, layout. Night follows the system unless `data-theme` is set on `<html>`. `data-density="compact"` switches row height. |
| `tokens/theme.css` | Tailwind CSS v4 `@theme` that maps the variables to utilities (`bg-paper`, `text-ink`, `bg-action`, `rounded-md`, `ease-drey`, `text-h1`, `font-hand`). |
| `tokens/tokens.json` | The same tokens in Design Tokens format, with night values under `$extensions.dark`. |
| `motion/motion.ts` | GSAP setup: plugin registration, the four eases, durations, `reducedMotion()`, and helpers for list reflow, copy confirmation and the phone sheet. |
| `specs/components.md` | Sizes, paddings, radii and states for every shared component, with the shadcn/ui part it is built on. |
| `specs/motion.md` | The fourteen motion moments: trigger, elements, properties, duration, ease, stagger, reduced-motion behaviour and a GSAP snippet. |
| `icons/svg/` | 129 icons. 24 px grid, 1.8 stroke, round caps and joins, `currentColor`. |
| `brand/svg/` | Logo (light, dark, one-colour ink, one-colour paper), wordmark and lockup with the lettering outlined, favicon, and the twelve mascot poses. |
| `brand/png/` | Favicons 16, 32, 48; Apple touch 180; app icons 192 and 512, normal and maskable; logo and lockups at 1x and 2x; mascot poses at 1x and 2x. |
| `readme/png/` | README banners and social previews (light and dark), six feature tiles, how-it-works sketches, device-frame screenshots, organisation avatar, docs header. 1x and 2x. |
| `launch/png/` | Link preview, five gallery images, four social cards, the press sheet and the sticker sheet. 1x and 2x. |

## Using it in the monorepo

1. Copy `tokens/tokens.css` and `tokens/theme.css` into `packages/ui/src/styles/` and import them after `tailwindcss` in `apps/web`.
2. Self-host Inter and Kalam with `@fontsource`. Inter is for every interface word; Kalam is for empty states, marketing and the mascot.
3. Put `motion/motion.ts` in `packages/ui/src/motion.ts`. Import it once on the client. GSAP 3.13 or later ships every plugin used here for free.
4. Import icons with SVGR (`?react`), always with `aria-hidden` next to a visible label.
5. Use `brand/png/icon-maskable-512.png` for the PWA manifest and `brand/svg/favicon.svg` with the PNG favicons as fallbacks.

## Rules that are easy to miss

- One primary (navy) button per view. Everything else is the default button.
- Focus is a 2 px ring with a 2 px paper gap, on `:focus-visible` only.
- Interface words never include: bucket, object, key, presigned, IAM, CORS, multipart, lifecycle, Glacier, RBAC, grant, node. Say storage, file, link, Archive, Deep freeze, role.
- Every moment checks reduced motion first and settles in 120 ms or less when it is on.
- Dialogs never stack; a second question replaces the first.
