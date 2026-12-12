import { sectionTitle } from "@/lib/section-title";

export async function generateMetadata() {
  return sectionTitle("Access review");
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
