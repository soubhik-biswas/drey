import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { decodeSegment, joinSegments, lastSegment } from "@/lib/route-params";
import { Viewer } from "@/components/Viewer";

type Params = { params: Promise<{ bucket: string; path: string[] }> };

export async function generateMetadata({ params }: Params) {
  const { bucket, path } = await params;
  return { title: lastSegment(path, decodeSegment(bucket)) };
}

export default async function FilePage({ params }: Params) {
  const { bucket, path } = await params;
  const row = getDb().prepare("select id from buckets where name = ?").get(decodeSegment(bucket)) as { id: number } | undefined;
  if (!row) notFound();
  return <Viewer bucketId={row.id} fileKey={joinSegments(path)} />;
}
