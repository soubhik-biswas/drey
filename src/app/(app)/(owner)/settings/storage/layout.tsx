import { sectionTitle } from "@/lib/section-title";

export async function generateMetadata() {
  return sectionTitle("Storage");
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
