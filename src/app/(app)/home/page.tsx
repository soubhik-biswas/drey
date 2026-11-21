import { requirePageUser } from "@/lib/server-session";
import { getSettings } from "@/lib/settings";
import { HomePage, type PartOfDay } from "@/components/home/HomePage";

export const metadata = { title: "Home" };

// The greeting follows the time zone set for Drey, so it matches the dates shown elsewhere.
function partOfDay(timeZone: string): PartOfDay {
  let hour = new Date().getHours();
  try {
    hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  } catch {}
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

export default async function Home() {
  const me = await requirePageUser();
  const firstName = me.name.trim().split(/\s+/)[0] || me.name;
  return <HomePage firstName={firstName} partOfDay={partOfDay(getSettings().timeZone)} />;
}
