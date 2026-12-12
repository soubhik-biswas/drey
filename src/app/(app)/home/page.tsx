import { principalForUser } from "@/lib/access";
import { homeData } from "@/lib/home";
import { recentOpens } from "@/lib/notifications";
import { requirePageUser } from "@/lib/server-session";
import { getSettings } from "@/lib/settings";
import { HomePage } from "@/components/home/HomePage";
import type { HomeData, Opened } from "@/components/home/types";
import { partOfDay } from "@/client/format";

export const metadata = { title: "Home" };

// A first guess from this Drey's time zone; the page corrects it from the viewer's own clock.
function hourIn(timeZone: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  } catch {
    return new Date().getHours();
  }
}

export default async function Home() {
  const me = await requirePageUser();
  const firstName = me.name.trim().split(/\s+/)[0] || me.name;
  const principal = principalForUser(me);
  // Sent with the page so the tiles are there on first paint; rows from the database need copying into plain objects first.
  const initial = JSON.parse(JSON.stringify(homeData(principal, me))) as HomeData;
  const opens = JSON.parse(JSON.stringify(recentOpens(principal, 3))) as Opened[];
  return <HomePage firstName={firstName} partOfDay={partOfDay(hourIn(getSettings().timeZone))} initial={initial} opens={opens} />;
}
