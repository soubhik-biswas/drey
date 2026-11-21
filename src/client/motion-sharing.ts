import { duration, gsap, reducedMotion } from "./motion";

type Point = { x: number; y: number };

// Motion spec moment 1: dropped files fly from where they were let go into the list.
export function flyIn(rows: Element[], from: Point | null) {
  if (!rows.length) return null;
  if (reducedMotion() || !from) {
    return gsap.fromTo(rows, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "none", clearProps: "opacity,visibility" });
  }
  const tl = gsap.timeline();
  rows.forEach((el, i) => {
    const box = el.getBoundingClientRect();
    const at = Math.min(i, 7) * 0.04;
    if (i >= 8) {
      tl.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.quick, ease: "drey", clearProps: "opacity,visibility" }, at);
      return;
    }
    const dx = from.x - (box.left + 28);
    const dy = from.y - (box.top + box.height / 2);
    // Different eases on x and y bend the straight line into a gentle arc.
    tl.fromTo(el, { x: dx }, { x: 0, duration: duration.sheet, ease: "drey" }, at)
      .fromTo(el, { y: dy, scale: 0.9 }, { y: 0, scale: 1, duration: duration.sheet, ease: "move" }, at)
      .fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "none" }, at)
      .set(el, { clearProps: "transform,opacity,visibility" }, at + duration.sheet);
  });
  return tl;
}

// Motion spec moment 8 for Ask for access: a paper plane lands where the sent note shows.
export function paperPlane(plane: Element, trail?: Element | null) {
  if (reducedMotion()) {
    if (trail) gsap.set(trail, { autoAlpha: 0 });
    return gsap.fromTo(plane, { autoAlpha: 0 }, { autoAlpha: 1, duration: duration.instant, ease: "none" });
  }
  const tl = gsap.timeline();
  tl.set(plane, { x: -72, y: 36, rotation: -28, scale: 0.7, autoAlpha: 0, transformOrigin: "50% 50%" })
    .to(plane, {
      keyframes: [
        { x: -34, y: -10, rotation: -10, scale: 0.9, autoAlpha: 1, duration: 0.18, ease: "drey" },
        { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.2, ease: "move" },
      ],
    });
  if (trail) {
    tl.fromTo(trail, { drawSVG: "0% 0%", autoAlpha: 1 }, { drawSVG: "0% 100%", duration: 0.34, ease: "move" }, 0).to(trail, { autoAlpha: 0, duration: duration.quick, ease: "exit" }, ">");
  }
  return tl;
}
