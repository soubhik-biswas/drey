"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { api, errorText, setLinkToken } from "@/client/api";
import { endsIn, formatDate, ROLE_LABEL, ROLE_TEXT } from "@/client/format";
import { Browser, type BrowserLinks } from "@/components/Browser";
import { Viewer } from "@/components/Viewer";
import { UploadPanel } from "@/components/UploadPanel";

type Info = {
  state: "ok" | "ended" | "stopped" | "unknown";
  dreyName: string;
  ownerName: string | null;
  bucketId?: number;
  target?: string | null;
  targetName?: string;
  targetType?: string;
  role?: string;
  endsAt?: number;
  needsPassword?: boolean;
  unlocked?: boolean;
  allowDownload?: boolean;
  message?: string | null;
};

export function LinkView({ token }: { token: string }) {
  const params = useSearchParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    setLinkToken(token);
    return api<Info>(`/links/${token}`).then(setInfo, (e) => setError(errorText(e)));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const links: BrowserLinks = useMemo(
    () => ({
      folder: (_b, prefix) => (info?.targetType === "file" ? `/l/${token}` : `/l/${token}?p=${encodeURIComponent(prefix)}`),
      file: (_b, key) => `/l/${token}?f=${encodeURIComponent(key)}`,
    }),
    [token, info?.targetType],
  );

  if (error && !info) return <main style={{ padding: 16 }}>{error}</main>;
  if (!info) return <main style={{ padding: 16 }}>Loading…</main>;

  if (info.state !== "ok") {
    return (
      <main style={{ maxWidth: 520, margin: "40px auto", padding: 16 }}>
        <h1>{info.state === "unknown" ? "This link doesn't work" : "This link has ended"}</h1>
        <p>
          {info.state === "unknown"
            ? "Check that you copied the whole address."
            : `${info.ownerName ?? "The owner"} ${info.state === "stopped" ? "stopped sharing" : "shared"} “${info.targetName}”${info.endsAt && info.state === "ended" ? ` until ${formatDate(info.endsAt)}` : ""}. Ask them for a new link.`}
        </p>
        <p className="muted">{info.dreyName}</p>
      </main>
    );
  }

  const header = (
    <header className="stack" style={{ marginBottom: 12 }}>
      <p className="muted" style={{ margin: 0 }}>
        {info.dreyName} · shared by {info.ownerName}
      </p>
      <h1 style={{ margin: 0 }}>{info.targetName}</h1>
      <p style={{ margin: 0 }}>
        {ROLE_LABEL[info.role!]}: {ROLE_TEXT[info.role!]} Link {endsIn(info.endsAt!)} ({formatDate(info.endsAt!)}).
      </p>
      {info.message && <blockquote>“{info.message}”</blockquote>}
    </header>
  );

  if (!info.unlocked) {
    return (
      <main style={{ maxWidth: 520, margin: "40px auto", padding: 16 }}>
        {header}
        <form
          className="stack panel"
          onSubmit={async (e) => {
            e.preventDefault();
            setError("");
            try {
              await api(`/links/${token}/unlock`, { body: { password } });
              await load();
            } catch (err) {
              setError(errorText(err));
            }
          }}
        >
          <label className="field">
            This link has a password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus />
          </label>
          {error && <p className="error">{error}</p>}
          <div>
            <button type="submit">Open</button>
          </div>
        </form>
      </main>
    );
  }

  const f = params.get("f");
  const p = params.get("p");
  const target = info.target ?? "";
  return (
    <main style={{ padding: 16, maxWidth: 1200, margin: "0 auto" }}>
      {header}
      {info.targetType === "file" ? (
        <Viewer bucketId={info.bucketId!} fileKey={target} links={links} />
      ) : f ? (
        <Viewer bucketId={info.bucketId!} fileKey={f} links={links} />
      ) : (
        <Browser bucketId={info.bucketId!} prefix={p && p.startsWith(target) ? p : target} links={links} rootPrefix={target} />
      )}
      <UploadPanel />
      <p className="muted">
        No account needed. {info.needsPassword ? "This link was opened with a password and " : "This link "}stops working on {formatDate(info.endsAt!)}.{" "}
        {info.allowDownload === false ? "Downloads are turned off; you can view files here." : "Download all asks for a folder on your computer (where the browser allows), then saves each file straight from storage into it, full size. Nothing is zipped or resized."}
      </p>
      <p className="muted">Shared from {info.dreyName}, a private Drey.</p>
    </main>
  );
}
