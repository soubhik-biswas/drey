import { sectionTitle } from "@/lib/section-title";

export async function generateMetadata() {
  return sectionTitle("Places");
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
