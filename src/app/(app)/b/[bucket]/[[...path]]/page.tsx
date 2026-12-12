import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { decodeSegment, joinSegments, lastSegment } from "@/lib/route-params";
import { Browser } from "@/components/Browser";

type Params = { params: Promise<{ bucket: string; path?: string[] }> };

export async function generateMetadata({ params }: Params) {
  const { bucket, path } = await params;
  const only = !path?.length && (getDb().prepare("select count(*) as n from buckets").get() as { n: number }).n === 1;
  return { title: only ? "Library" : lastSegment(path, decodeSegment(bucket)) };
}

export default async function FolderPage({ params }: Params) {
  const { bucket, path } = await params;
  const name = decodeSegment(bucket);
  const row = getDb().prepare("select id from buckets where name = ?").get(name) as { id: number } | undefined;
  if (!row) notFound();
  const joined = joinSegments(path);
  return <Browser bucketId={row.id} prefix={joined ? joined + "/" : ""} />;
}
