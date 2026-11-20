import { requirePageUser } from "@/lib/server-session";
import { dreyName } from "@/lib/auth";
import { listBuckets, bucketStats } from "@/lib/buckets";
import { endingSoonCount } from "@/lib/shares";
import { Sidebar } from "@/components/Sidebar";
import { UploadPanel } from "@/components/UploadPanel";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requirePageUser();
  const isOwner = me.role === "owner";
  const buckets = isOwner ? listBuckets().map((b) => ({ id: b.id, name: b.name, reachable: !!b.reachable, bytes: bucketStats(b.id).bytes })) : [];
  return (
    <div className="shell">
      <Sidebar dreyName={dreyName()} me={{ name: me.name, email: me.email, role: me.role }} buckets={buckets} endingSoon={isOwner ? endingSoonCount() : 0} />
      <main>{children}</main>
      <UploadPanel />
    </div>
  );
}
