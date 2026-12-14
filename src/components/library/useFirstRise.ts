import { useLayoutEffect, type RefObject } from "react";
import { firstToRise, riseStagger } from "@/client/first-rise";
import { riseIn } from "@/client/motion";
import { landingNow } from "./tile-flight";

// Runs when a folder's listing first arrives; refreshes of the same folder keep the same place, so they stay still.
export function useFirstRise(zone: RefObject<HTMLElement | null>, place: string | null) {
  useLayoutEffect(() => {
    if (!place || landingNow()) return;
    const items = [...(zone.current?.querySelectorAll<HTMLElement>("[data-flip-id]") ?? [])];
    const first = firstToRise(items, (el) => el.getBoundingClientRect().top, window.innerHeight);
    const rise = riseIn(first, { max: first.length, stagger: riseStagger(first.length) });
    return () => void rise?.progress(1).kill();
  }, [zone, place]);
}
