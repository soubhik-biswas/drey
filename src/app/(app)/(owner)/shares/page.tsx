"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { fileHref, folderHref } from "@/client/format";
import { ShareRow, type Share } from "@/components/ShareDialog";

type Tab = "active" | "ending" | "ended";

export default function SharesPage() {
  const [shares, setShares] = useState<Share[]>([]);
  const [tab, setTab] = useState<Tab>("active");
  const [error, setError] = useState("");
  const load = () => api<{ shares: Share[] }>("/shares?all=1").then((r) => setShares(r.shares), (e) => setError(errorText(e)));
  useEffect(() => {
    void load();
  }, []);
  const groups: Record<Tab, Share[]> = {
    active: shares.filter((s) => ["active", "pending", "ending"].includes(s.status)),
    ending: shares.filter((s) => s.status === "ending"),
    ended: shares.filter((s) => s.status === "ended" || s.status === "stopped"),
  };
  const labels: Record<Tab, string> = { active: "Active", ending: "Ending this week", ended: "Ended" };
  return (
    <>
      <h1>Shares</h1>
      <p className="muted">Everything you've shared, and when each one ends.</p>
      <div className="row" role="tablist">
        {(Object.keys(labels) as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} style={{ fontWeight: tab === t ? 700 : 400 }}>
            {labels[t]} · {groups[t].length}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {!groups[tab].length && <p>{tab === "active" ? "Nothing is shared right now. Open a folder or file and choose Share." : "Nothing here."}</p>}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {groups[tab].map((s) => (
          <li key={s.id}>
            <strong>{s.targetName}</strong>{" "}
            <Link href={s.targetType === "file" ? fileHref(s.bucketName!, s.target) : folderHref(s.bucketName!, s.target)} className="mono">
              {s.bucketName}/{s.target || "(whole bucket)"}
            </Link>
            <ul style={{ listStyle: "none", padding: 0 }}>
              <ShareRow share={s} onChange={load} />
            </ul>
          </li>
        ))}
      </ul>
      <p className="muted">When a share ends, the person or link loses access straight away. Files they added stay in your bucket.</p>
    </>
  );
}
