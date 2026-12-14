import { sectionTitle } from "@/lib/section-title";
import { SettingsFrame } from "./SettingsNav";

export async function generateMetadata() {
  return sectionTitle("Settings");
}

// The frame lives here so the settings list stays put while one section swaps for another.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <SettingsFrame>{children}</SettingsFrame>;
}
