import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { decodeSegment, joinSegments } from "@/lib/route-params";
import { Browser } from "@/components/Browser";

export default async function FolderPage({ params }: { params: Promise<{ bucket: string; path?: string[] }> }) {
  const { bucket, path } = await params;
  const name = decodeSegment(bucket);
  const row = getDb().prepare("select id from buckets where name = ?").get(name) as { id: number } | undefined;
  if (!row) notFound();
  const joined = joinSegments(path);
  return <Browser bucketId={row.id} prefix={joined ? joined + "/" : ""} />;
}
