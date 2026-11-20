"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { endsIn, fileHref, folderHref, formatDate, ROLE_LABEL, ROLE_TEXT } from "@/client/format";
import type { Share } from "@/components/ShareDialog";

export default function SharedWithMePage() {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ shares: Share[] }>("/shared-with-me").then((r) => setShares(r.shares), (e) => setError(errorText(e)));
  }, []);
  return (
    <>
      <h1>Shared with you</h1>
      {error && <p className="error">{error}</p>}
      {shares && !shares.length && <p>Nothing is shared with you right now. Shares end on a date the owner picks; ask them to extend one if you need it.</p>}
      <ul>
        {shares?.map((s) => (
          <li key={s.id} className="panel" style={{ listStyle: "none" }}>
            <Link href={s.targetType === "file" ? fileHref(s.bucketName!, s.target) : folderHref(s.bucketName!, s.target)}>
              <strong>{s.targetName}</strong>
            </Link>{" "}
            <span className="muted">
              {s.targetType} · {ROLE_LABEL[s.role]} ({ROLE_TEXT[s.role]}) · {endsIn(s.endsAt)}, {formatDate(s.endsAt)}
            </span>
            {s.message && <blockquote>“{s.message}”</blockquote>}
          </li>
        ))}
      </ul>
    </>
  );
}
