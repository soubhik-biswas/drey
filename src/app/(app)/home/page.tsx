import { principalForUser } from "@/lib/access";
import { homeData } from "@/lib/home";
import { recentOpens } from "@/lib/notifications";
import { requirePageUser } from "@/lib/server-session";
import { getSettings } from "@/lib/settings";
import { HomePage } from "@/components/home/HomePage";
import type { HomeData, Opened } from "@/components/home/types";
import { momentIn } from "@/client/greeting";

export const metadata = { title: "Home" };

export default async function Home() {
  const me = await requirePageUser();
  const firstName = me.name.trim().split(/\s+/)[0] || me.name;
  const principal = principalForUser(me);
  // Sent with the page so the tiles are there on first paint; rows from the database need copying into plain objects first.
  const initial = JSON.parse(JSON.stringify(homeData(principal, me))) as HomeData;
  const opens = JSON.parse(JSON.stringify(recentOpens(principal, 3))) as Opened[];
  // A first guess from this Drey's time zone; the page corrects it from the viewer's own clock.
  return <HomePage firstName={firstName} moment={momentIn(getSettings().timeZone)} initial={initial} opens={opens} />;
}
