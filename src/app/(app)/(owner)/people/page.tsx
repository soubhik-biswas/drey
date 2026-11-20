"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { endsIn, formatDate, formatDateTime, ROLE_LABEL } from "@/client/format";
import { ShareDialog, type Share } from "@/components/ShareDialog";

type Person = { id: number; email: string; name: string; createdAt: number; lastSeenAt: number | null; signIn: string; status: string; shares: Share[] };
type Data = { owner: { name: string; email: string; lastSeenAt: number | null; signIn: string }; people: Person[]; pending: Share[]; links: Share[] };

function InviteGuest({ onDone }: { onDone: () => void }) {
  const [buckets, setBuckets] = useState<{ id: number; name: string }[]>([]);
  const [bucket, setBucket] = useState<number | null>(null);
  const [path, setPath] = useState("");
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    api<{ buckets: { id: number; name: string }[] }>("/buckets").then((r) => (setBuckets(r.buckets), setBucket(r.buckets[0]?.id ?? null)));
  }, []);
  if (target !== null && bucket)
    return <ShareDialog bucketId={bucket} target={target} targetName={target ? target.replace(/\/$/, "").split("/").pop()! : buckets.find((b) => b.id === bucket)?.name ?? ""} onClose={onDone} />;
  return (
    <form
      className="panel row"
      onSubmit={(e) => {
        e.preventDefault();
        const p = path.trim().replace(/^\/+/, "");
        setTarget(p && !p.endsWith("/") && !/\.[a-z0-9]{1,5}$/i.test(p) ? p + "/" : p);
      }}
    >
      <label>
        Bucket{" "}
        <select value={bucket ?? ""} onChange={(e) => setBucket(Number(e.target.value))}>
          {buckets.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Folder or file to share (S3 path, empty for the whole bucket) <input className="mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder="Photos/Wedding 2026/" />
      </label>
      <button type="submit">Next</button>
      <button type="button" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

export default function PeoplePage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [reset, setReset] = useState<{ id: number; url: string; emailed: boolean } | null>(null);
  const [resent, setResent] = useState<Record<number, string>>({});
  const [confirm, setConfirm] = useState<number | null>(null);
  const load = () => api<Data>("/people").then(setData, (e) => setError(errorText(e)));
  useEffect(() => {
    void load();
  }, []);

  const act = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <>
      <h1>People</h1>
      <p className="muted">Guests only see what you share with them. You're the only owner.</p>
      {data && (
        <p>
          Guests {data.people.length} · Waiting to accept {data.pending.length} · Active links {data.links.length}
        </p>
      )}
      <button type="button" onClick={() => setInviting(true)}>
        Invite a guest
      </button>
      {inviting && <InviteGuest onDone={() => (setInviting(false), load())} />}
      {error && <p className="error">{error}</p>}
      {data && (
        <table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Status</th>
              <th>Shares</th>
              <th>Last seen</th>
              <th>Sign-in</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                {data.owner.name}
                <div className="muted">{data.owner.email}</div>
              </td>
              <td>Owner</td>
              <td>Everything</td>
              <td>Now</td>
              <td>{data.owner.signIn}</td>
              <td>
                <Link href="/account">Your account</Link>
              </td>
            </tr>
            {data.people.map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name}
                  <div className="muted">{p.email}</div>
                </td>
                <td>{p.status === "active" ? "Active" : "No active shares"}</td>
                <td>
                  {p.shares.length}
                  <ul>
                    {p.shares.map((s) => (
                      <li key={s.id} className="muted">
                        <span className="mono">
                          {s.bucketName}/{s.target}
                        </span>{" "}
                        · {ROLE_LABEL[s.role]} · {endsIn(s.endsAt)}
                      </li>
                    ))}
                  </ul>
                </td>
                <td>{p.lastSeenAt ? formatDateTime(p.lastSeenAt) : "Never"}</td>
                <td>{p.signIn}</td>
                <td className="stack">
                  <button type="button" onClick={() => act(async () => setReset({ id: p.id, ...(await api<{ url: string; emailed: boolean }>(`/people/${p.id}/reset-link`, { body: {} })) }))}>
                    Send reset link
                  </button>
                  {!p.shares.length && <Link href="/library">Share something</Link>}
                  {confirm === p.id ? (
                    <span>
                      Remove {p.name}?{" "}
                      <button type="button" onClick={() => act(async () => (await api(`/people/${p.id}`, { method: "DELETE", body: {} }), setConfirm(null), await load()))}>
                        Remove
                      </button>{" "}
                      <button type="button" onClick={() => setConfirm(null)}>
                        Keep
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setConfirm(p.id)}>
                      Remove…
                    </button>
                  )}
                  {reset?.id === p.id && (
                    <span className="ok">
                      {reset.emailed ? "Emailed. " : ""}Link (7 days): <input readOnly value={reset.url} className="mono" aria-label="Reset link" />
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {data.pending.map((s) => (
              <tr key={"p" + s.id}>
                <td>{s.person?.email}</td>
                <td>Invited {formatDate(s.createdAt)}</td>
                <td>
                  1{" "}
                  <span className="muted mono">
                    {s.bucketName}/{s.target}
                  </span>
                </td>
                <td>—</td>
                <td>—</td>
                <td>
                  <button type="button" onClick={() => act(async () => {
                    const r = await api(`/shares/${s.id}/resend`, { body: {} });
                    setResent({ ...resent, [s.id]: r.emailed ? "Sent again." : r.url });
                  })}>
                    Resend invite
                  </button>
                  {resent[s.id] && <div className="ok mono">{resent[s.id]}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted">Removing a guest ends their shares and signs them out. Files they added stay in your bucket.</p>
    </>
  );
}
