# Motion spec

Fourteen moments. Durations come from `duration` and eases from `ease` in `motion.ts`. Every moment checks `reducedMotion()` first.

## 1. Upload lands

| | |
|---|---|
| Trigger | Files dropped or picked |
| Elements | Drop ghosts, tray row, progress ring, tick, folder count |
| Properties | x, y on a curved path; scale .9 → 1; ring stroke; tick drawn |
| Duration | 250 ms flight · ring follows real progress · 200 ms tick |
| Ease | drey |
| Stagger | 40 ms per file, first 8 only |
| Reduced motion | No flight. Ring and tick swap in with a 120 ms fade. |

```ts
gsap.to(ghosts,{motionPath:{path:curve,autoRotate:false},scale:.9,duration:.25,ease:"drey",stagger:.04})
gsap.fromTo(tick,{drawSVG:0},{drawSVG:"100%",duration:.2,ease:"drey"})
```

## 2. Move by drag

| | |
|---|---|
| Trigger | Pointer down and move 6 px on a row |
| Elements | Lifted row, ghost with count, target folder, rows below |
| Properties | scale 1.02 and shadow on lift; folder icon morphs open; rows reflow |
| Duration | 160 ms lift · 200 ms reflow |
| Ease | drey / move |
| Stagger | None |
| Reduced motion | No lift or morph. Rows jump, then a 120 ms fade on the moved row. |

```ts
Draggable.create(ghost,{onDrag:hitTest})
const s=Flip.getState(rows); move(); Flip.from(s,{duration:.2,ease:"move"})
gsap.to(icon,{morphSVG:folderOpen,duration:.16})
```

## 3. Share link copied

| | |
|---|---|
| Trigger | Copy link pressed |
| Elements | Button icon and label, marker under the link, toast |
| Properties | icon morph link → tick; label swap; marker scaleX 0 → 1 |
| Duration | 160 ms |
| Ease | drey |
| Stagger | None |
| Reduced motion | Label swap only. |

```ts
gsap.to(icon,{morphSVG:tickPath,duration:.16,ease:"drey"})
gsap.fromTo(marker,{scaleX:0},{scaleX:1,transformOrigin:"0 50%",duration:.16})
```

## 4. Delete and undo

| | |
|---|---|
| Trigger | Delete button, or ⌫ on a keyboard |
| Elements | Deleted rows, rows below, toast with countdown |
| Properties | row x −16 and fade; gap closes; toast rises; bar empties over 6 s |
| Duration | 200 ms out · 250 ms toast |
| Ease | exit / drey |
| Stagger | 20 ms per row, first 10 only |
| Reduced motion | Fade only, no travel. Toast appears without rising. |

```ts
const s=Flip.getState(rows)
gsap.to(gone,{x:-16,autoAlpha:0,duration:.2,ease:"exit",onComplete:()=>{remove();Flip.from(s,{duration:.2,ease:"move"})}})
```

## 5. Freeze and thaw

| | |
|---|---|
| Trigger | Item moved to Deep freeze or brought back |
| Elements | Row wash, frost crystal, Deep freeze mark |
| Properties | wash clip-path left → right; crystal drawn; mark pops |
| Duration | 900 ms |
| Ease | move, mascot for the mark |
| Stagger | 6 lines of the crystal, 60 ms |
| Reduced motion | Mark appears with a 120 ms fade, no wash. |

```ts
gsap.timeline().fromTo(wash,{clipPath:"inset(0 100% 0 0)"},{clipPath:"inset(0 0% 0 0)",duration:.6,ease:"move"})
 .from(crystal.children,{drawSVG:0,stagger:.06},"<.1").from(mark,{scale:.6,ease:"mascot",duration:.25})
```

## 6. Phone sheet

| | |
|---|---|
| Trigger | More pressed, or a drag on the handle |
| Elements | Sheet, scrim, content behind |
| Properties | y follows the finger; snaps at half and full; scrim tied to y |
| Duration | 250 ms snap · flick uses inertia |
| Ease | drey |
| Stagger | None |
| Reduced motion | Snaps without travel; scrim fades 120 ms. |

```ts
Draggable.create(sheet,{type:"y",bounds,inertia:true,snap:{y:[full,half,closed]},onDrag:()=>scrim.style.opacity=1-y/closed})
```

## 7. Photo opens

| | |
|---|---|
| Trigger | Tile opened |
| Elements | Tile, viewer image, backdrop, controls |
| Properties | Flip from tile to full; backdrop fades; controls 120 ms later |
| Duration | 250 ms |
| Ease | move |
| Stagger | Controls after 120 ms |
| Reduced motion | Crossfade 120 ms. |

```ts
const s=Flip.getState(img); viewer.append(img)
Flip.from(s,{duration:.25,ease:"move",absolute:true}); gsap.from(controls,{autoAlpha:0,delay:.12})
```

## 8. Command palette

| | |
|---|---|
| Trigger | ⌘K or the search bar |
| Elements | Palette, scrim, result rows |
| Properties | scale .98 → 1 and fade; rows fade up 4 px |
| Duration | 160 ms |
| Ease | drey |
| Stagger | 20 ms per row |
| Reduced motion | Fade only. |

```ts
gsap.fromTo(palette,{scale:.98,autoAlpha:0},{scale:1,autoAlpha:1,duration:.16,ease:"drey"})
gsap.from(rows,{y:4,autoAlpha:0,stagger:.02})
```

## 9. Storage meter fills

| | |
|---|---|
| Trigger | First visit of the day to Home or Storage |
| Elements | Meter segments, numbers |
| Properties | segments scaleX from 0; numbers count up |
| Duration | 900 ms |
| Ease | move |
| Stagger | 80 ms per segment |
| Reduced motion | Static final state. |

```ts
gsap.from(segments,{scaleX:0,transformOrigin:"0 50%",duration:.9,ease:"move",stagger:.08})
gsap.from(num,{textContent:0,snap:{textContent:1},duration:.9})
```

## 10. Lock clicks shut

| | |
|---|---|
| Trigger | Lock until a date confirmed |
| Elements | Padlock shackle, body, stamp |
| Properties | shackle y −3 → 0 with a squash; stamp rotates in |
| Duration | 200 ms |
| Ease | mascot |
| Stagger | None |
| Reduced motion | Static locked state. |

```ts
gsap.timeline().to(shackle,{y:3,duration:.12,ease:"exit"}).to(body,{scaleY:.94,yoyo:true,repeat:1,duration:.06}).from(stamp,{rotate:-12,scale:1.2,autoAlpha:0,ease:"mascot"})
```

## 11. Acorn moods

| | |
|---|---|
| Trigger | Empty, waiting, success and offline moments |
| Elements | Mascot arms, eyes, props |
| Properties | arm paths morph between poses; blink; small hop on success |
| Duration | 250 ms pose · 120 ms blink |
| Ease | mascot |
| Stagger | Blink every 6 s on empty states only |
| Reduced motion | Pose swaps with no morph; no blink or hop. |

```ts
gsap.to(armL,{morphSVG:poses.celebrating.armL,duration:.25,ease:"mascot"})
gsap.to(mascot,{y:-6,yoyo:true,repeat:1,duration:.15})
```

## 12. Empty state draws

| | |
|---|---|
| Trigger | An empty place opens, once per session |
| Elements | Mascot lines, title, buttons |
| Properties | mascot strokes drawn; title and buttons fade up |
| Duration | 900 ms |
| Ease | move |
| Stagger | Lines 40 ms apart |
| Reduced motion | Shown complete. |

```ts
gsap.from(mascot.querySelectorAll("path"),{drawSVG:0,duration:.6,stagger:.04,ease:"move"})
gsap.from([title,buttons],{y:6,autoAlpha:0,delay:.6,stagger:.08})
```

## 13. Logo draws

| | |
|---|---|
| Trigger | App start, sign-in and the marketing hero |
| Elements | Acorn body, cap, hatching, leaf, wordmark |
| Properties | strokes drawn in order; hatching wipes; leaf pops |
| Duration | 900 ms |
| Ease | move, mascot for the leaf |
| Stagger | Hatching 30 ms per line |
| Reduced motion | Logo shown complete. |

```ts
gsap.timeline().from(body,{drawSVG:0,duration:.4,ease:"move"}).from(cap,{drawSVG:0,duration:.25},"-=.1")
 .from(hatch,{drawSVG:0,stagger:.03},"-=.1").from(leaf,{scale:0,ease:"mascot",duration:.2})
```

## 14. Marketing hero

| | |
|---|---|
| Trigger | Landing page opens and scrolls |
| Elements | Punchline words, install line, three how-it-works sketches |
| Properties | words rise 12 px; command types; sketches draw tied to scroll |
| Duration | 600 ms words · scroll-linked sketches |
| Ease | drey |
| Stagger | 40 ms per word |
| Reduced motion | Everything shown; no scroll-linked motion. |

```ts
SplitText.create(h1,{type:"words",onSplit:s=>gsap.from(s.words,{y:12,autoAlpha:0,stagger:.04,ease:"drey"})})
gsap.from(sketch.querySelectorAll("path"),{drawSVG:0,scrollTrigger:{trigger:sketch,scrub:true}})
```
