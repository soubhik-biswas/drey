import { sectionTitle } from "@/lib/section-title";

export async function generateMetadata() {
  return sectionTitle("Photos");
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
