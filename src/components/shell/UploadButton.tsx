"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { destinations, type Dest } from "@/client/destinations";
import { uploads } from "@/client/uploader";
import { Button, Dialog, DialogClose, Fab, Field, Input, Select } from "@/components/ui";
import { useOnline } from "./OfflineBanner";
import { usePrimaryClaimed } from "./primary-store";

let shared: Promise<Dest[]> | null = null;
function loadDestinations(fresh = false) {
  if (fresh || !shared) {
    const p = destinations();
    shared = p;
    p.catch(() => {
      if (shared === p) shared = null;
    });
  }
  return shared;
}

type Target = { bucketId: number; prefix: string; sub: string };

function folderTarget(path: string, dests: Dest[]): Target | null {
  const m = /^\/b\/([^/]+)(?:\/(.*))?$/.exec(path);
  if (!m) return null;
  let bucket: string;
  let prefix: string;
  try {
    bucket = decodeURIComponent(m[1]);
    const rest = (m[2] ?? "").split("/").filter(Boolean).map(decodeURIComponent).join("/");
    prefix = rest ? rest + "/" : "";
  } catch {
    return null;
  }
  const d = dests.find((x) => x.bucketName === bucket && prefix.startsWith(x.prefix));
  return d ? { bucketId: d.bucketId, prefix, sub: "" } : null;
}

// The library folder header has its own Upload menu, and the vault encrypts its own uploads, so the top bar steps aside there.
const OWN_UPLOAD = (p: string) => p.startsWith("/b/") || p === "/vault" || p.startsWith("/vault/");
// Pages with no navy button of their own, where the top bar Upload can be the one primary.
const PRIMARY_HERE = ["/home", "/library", "/photos", "/search", "/shares", "/shared", "/activity", "/settings", "/settings/addons"];

// One upload flow for every button that starts it: pick where the files go, then pick the files.
export function useUploadFlow() {
  const path = usePathname();
  const online = useOnline();
  const [dests, setDests] = useState<Dest[]>([]);
  const [picking, setPicking] = useState(false);
  const [dest, setDest] = useState(0);
  const [folder, setFolder] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<Target | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [seenPath, setSeenPath] = useState(path);

  if (seenPath !== path) {
    setSeenPath(path);
    if (failed) setAttempt((n) => n + 1);
  }

  useEffect(() => {
    if (!online) return;
    let live = true;
    loadDestinations().then(
      (d) => {
        if (!live) return;
        setDests(d);
        setFailed(false);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [online, attempt]);

  useEffect(() => {
    if (!failed) return;
    const retry = () => setAttempt((n) => n + 1);
    window.addEventListener("focus", retry);
    return () => window.removeEventListener("focus", retry);
  }, [failed]);

  const start = () => {
    const here = folderTarget(path, dests);
    if (here) {
      target.current = here;
      input.current?.click();
      return;
    }
    setDest(0);
    setFolder("");
    setPicking(true);
    loadDestinations(true).then(setDests, () => {});
  };

  const choose = () => {
    const d = dests[dest];
    if (!d) return;
    target.current = { bucketId: d.bucketId, prefix: d.prefix, sub: folder.trim().replace(/^\/+|\/+$/g, "") };
    input.current?.click();
  };

  const onFiles = (list: FileList | null) => {
    const t = target.current;
    const files = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    if (!t || !files.length) return;
    uploads().add(
      files.map((file) => ({ file, path: t.sub ? `${t.sub}/${file.name}` : file.name })),
      t.bucketId,
      t.prefix,
    );
    setPicking(false);
  };

  const flow = (
    <>
      <input ref={input} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(e) => onFiles(e.target.files)} />
      <Dialog
        open={picking}
        onOpenChange={setPicking}
        title="Upload files"
        description="Pick where they go. You choose the files next."
        footer={
          <>
            <DialogClose>Cancel</DialogClose>
            <Button type="button" variant="primary" icon="upload" onClick={choose} disabled={!dests[dest] || !online}>
              Choose files
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Save to">
            <Select block value={dest} onChange={(e) => setDest(Number(e.target.value))}>
              {dests.map((d, i) => (
                <option key={d.label} value={i}>
                  {d.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Folder inside it" optional hint="Leave empty to upload to the top level.">
            <Input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Holiday 2026" />
          </Field>
        </div>
      </Dialog>
    </>
  );

  return { ready: dests.length > 0, online, start, flow };
}

export function UploadButton({ variant }: { variant: "bar" | "bar-sm" | "fab" }) {
  const path = usePathname();
  const { ready, online, start, flow } = useUploadFlow();
  const claimed = usePrimaryClaimed();

  const primary = PRIMARY_HERE.includes(path) && !claimed;
  if (!ready) return null;
  if (variant === "fab" ? !primary : OWN_UPLOAD(path)) return null;

  return (
    <>
      {flow}
      {variant === "fab" ? (
        <Fab icon="upload" label="Upload" onClick={start} disabled={!online} />
      ) : (
        <Button type="button" variant={primary ? "primary" : "default"} size={variant === "bar-sm" ? "sm" : "default"} icon="upload" onClick={start} disabled={!online} title={online ? undefined : "You’re offline"}>
          Upload
        </Button>
      )}
    </>
  );
}
