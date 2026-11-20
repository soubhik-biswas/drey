import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { decodeSegment, joinSegments } from "@/lib/route-params";
import { Viewer } from "@/components/Viewer";

export default async function FilePage({ params }: { params: Promise<{ bucket: string; path: string[] }> }) {
  const { bucket, path } = await params;
  const row = getDb().prepare("select id from buckets where name = ?").get(decodeSegment(bucket)) as { id: number } | undefined;
  if (!row) notFound();
  return <Viewer bucketId={row.id} fileKey={joinSegments(path)} />;
}
