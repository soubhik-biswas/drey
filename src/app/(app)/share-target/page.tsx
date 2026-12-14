"use client";

import { useEffect, useState } from "react";
import { errorText } from "@/client/api";
import { uploads } from "@/client/uploader";
import { destinations, type Dest } from "@/client/destinations";
import { formatBytes } from "@/client/format";
import { Banner, Button, Card, EmptyState, Field, FileName, Input, PageHeader, Select, SkeletonRows, fileKind } from "@/components/ui";

const SHOWN = 6;

function readShared(): Promise<File[]> {
  return new Promise((resolve) => {
    const open = indexedDB.open("drey-share", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files", { autoIncrement: true });
    open.onerror = () => resolve([]);
    open.onsuccess = () => {
      const tx = open.result.transaction("files", "readonly");
      const req = tx.objectStore("files").getAll();
      req.onsuccess = () => resolve(req.result as File[]);
      req.onerror = () => resolve([]);
    };
  });
}

function clearShared() {
  const open = indexedDB.open("drey-share", 1);
  open.onsuccess = () => open.result.transaction("files", "readwrite").objectStore("files").clear();
}

export default function ShareTargetPage() {
  const [files, setFiles] = useState<File[]>([]);
  const [read, setRead] = useState(false);
  const [dests, setDests] = useState<Dest[]>([]);
  const [destsReady, setDestsReady] = useState(false);
  const [dest, setDest] = useState(0);
  const [folder, setFolder] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);

  useEffect(() => {
    readShared().then(setFiles).finally(() => setRead(true));
    loadDests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function loadDests() {
    destinations().then(setDests, (e) => setError(errorText(e))).finally(() => setDestsReady(true));
  }

  function send() {
    const d = dests[dest];
    if (!d) return;
    const sub = folder.trim().replace(/^\/+|\/+$/g, "");
    uploads().add(
      files.map((file) => ({ file, path: sub ? `${sub}/${file.name}` : file.name })),
      d.bucketId,
      d.prefix,
    );
    clearShared();
    setSent(true);
  }

  const total = files.reduce((a, f) => a + f.size, 0);
  const shown = all ? files : files.slice(0, SHOWN);
  const sub = folder.trim().replace(/^\/+|\/+$/g, "");
  const where = [dests[dest]?.label.replace(/\/+$/, ""), sub].filter(Boolean).join(" / ");
  const noun = files.length === 1 ? "file" : "files";

  return (
    <div className="page-form">
      <PageHeader title="Save to Drey" description="Files shared from another app land here first. Pick where they go." />

      {error && (
        <Banner
          tone="bad"
          className="mt-5"
          action={
            <Button
              size="sm"
              type="button"
              icon="refresh"
              onClick={() => {
                setError("");
                loadDests();
              }}
            >
              Try again
            </Button>
          }
        >
          {error}
        </Banner>
      )}

      {!read && <SkeletonRows rows={3} label="Reading shared files" className="mt-6" />}

      {read && !files.length && !sent && (
        <EmptyState
          pose="searching"
          drawKey="share-target"
          className="mt-6"
          title="Nothing was shared"
          description="Use your phone's share sheet and pick Drey."
        />
      )}

      {files.length > 0 && !sent && (
        <>
          <Card as="section" padding="none" aria-label="Shared files" className="mt-6 overflow-hidden">
            <p className="flex items-baseline gap-2 border-b border-line px-4 py-3">
              <span className="flex-1 font-semibold text-ink">
                {files.length.toLocaleString("en-GB")} {noun}
              </span>
              <span className="text-small text-muted tnum">{formatBytes(total)}</span>
            </p>
            <ul>
              {shown.map((f, i) => (
                <li key={`${i}-${f.name}`} className="flex min-h-(--row-height) items-center border-t border-line px-4 py-2 first:border-t-0">
                  <FileName name={f.name} kind={fileKind(f.name, f.type)} sub={formatBytes(f.size)} />
                </li>
              ))}
            </ul>
            {files.length > SHOWN && (
              <div className="border-t border-line px-2 py-1.5">
                <Button size="sm" variant="ghost" type="button" iconEnd={all ? "chev-d" : "chev-r"} aria-expanded={all} onClick={() => setAll((v) => !v)}>
                  {all ? "Show fewer" : `Show all ${files.length.toLocaleString("en-GB")}`}
                </Button>
              </div>
            )}
          </Card>

          <Card padding="md" className="mt-4 flex flex-col gap-4">
            <Field label="Save to">
              <Select block value={dest} onChange={(e) => setDest(Number(e.target.value))}>
                {dests.map((d, i) => (
                  <option key={d.label} value={i}>
                    {d.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Folder inside it" optional>
              <Input inputClassName="font-mono" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Shared from phone" />
            </Field>
            {where && <p className="text-small text-muted">Goes to {where}</p>}
          </Card>

          {destsReady && !dests.length && !error && (
            <Banner tone="warn" className="mt-4">
              You don&apos;t have a folder you can upload to. Ask the owner to share one with you as an uploader or editor.
            </Banner>
          )}

          <div className="mt-5">
            <Button variant="primary" size="lg" block icon="upload" type="button" onClick={send} disabled={!dests.length}>
              Upload {files.length.toLocaleString("en-GB")} {noun}
            </Button>
          </div>
        </>
      )}

      {sent && (
        <Banner tone="ok" title="Uploading" className="mt-6">
          You can follow progress in the upload panel below.
        </Banner>
      )}
    </div>
  );
}
