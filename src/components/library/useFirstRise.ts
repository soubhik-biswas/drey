import { useLayoutEffect, type RefObject } from "react";
import { firstScreenful, riseStagger } from "@/client/first-rise";
import { riseIn } from "@/client/motion";
import { landingNow } from "./tile-flight";

// Runs when a folder's listing first arrives; refreshes of the same folder keep the same place, so they stay still.
export function useFirstRise(zone: RefObject<HTMLElement | null>, place: string | null) {
  useLayoutEffect(() => {
    if (!place || landingNow()) return;
    const items = [...(zone.current?.querySelectorAll<HTMLElement>("[data-flip-id]") ?? [])];
    const count = firstScreenful(
      items.map((el) => el.getBoundingClientRect().top),
      window.innerHeight,
    );
    const rise = riseIn(items.slice(0, count), { max: count, stagger: riseStagger(count) });
    return () => void rise?.progress(1).kill();
  }, [zone, place]);
}
