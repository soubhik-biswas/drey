import { requirePageOwner } from "@/lib/server-session";

export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  await requirePageOwner();
  return <>{children}</>;
}
