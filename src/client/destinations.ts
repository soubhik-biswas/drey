"use client";

import { api } from "./api";

export type Dest = { bucketId: number; bucketName: string; prefix: string; label: string };

export async function destinations(): Promise<Dest[]> {
  const state = await api("/state");
  if (state.me?.role === "owner") {
    const { buckets } = await api<{ buckets: { id: number; name: string }[] }>("/buckets");
    return buckets.map((b) => ({ bucketId: b.id, bucketName: b.name, prefix: "", label: b.name }));
  }
  const { shares } = await api<{ shares: { bucketId: number; bucketName: string; target: string; targetType: string; role: string; targetName: string }[] }>("/shared-with-me");
  return shares
    .filter((s) => s.targetType !== "file" && (s.role === "uploader" || s.role === "editor"))
    .map((s) => ({ bucketId: s.bucketId, bucketName: s.bucketName, prefix: s.target, label: `${s.bucketName}/${s.target}` }));
}

