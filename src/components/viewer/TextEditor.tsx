"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiError, api, errorText, getLinkToken } from "@/client/api";
import { formatRelative, formatWhen } from "@/client/format";
import { KEYS } from "@/client/shortcuts";
import { Banner, Button, Icon, Kbd, LoadingRegion, Menu, Segmented, Skeleton, SkeletonLines, Spinner, cn, fileKind, toast, useMediaQuery } from "@/components/ui";
import type { Detail } from "./detail";
import { Markdown } from "./markdown";
import { useShortcutLabel } from "@/components/shell/palette-store";
import { NoPreview } from "./previews";
import { isSheet } from "./sheet";
import { SheetTable } from "./SheetTable";

type Doc = { text: string; etag: string; size: number; lastModified: number; eol: "lf" | "crlf"; bom: boolean; versioning: boolean; copy: boolean };
type View = "write" | "split" | "preview";
type Status = "idle" | "saving" | "saved" | "error" | "conflict";

const AUTOSAVE_MS = 1500;
const LABEL: Record<string, string> = { markdown: "Markdown", code: "Code", sheet: "Spreadsheet" };

const Line = memo(function Line({ n, text, wrap, gutter }: { n: number; text: string; wrap: boolean; gutter: string }) {
  return (
    <div className="flex">
      <span className="sticky left-0 z-[1] shrink-0 bg-surface pr-3 pl-4 text-right text-muted select-none" style={{ width: gutter }}>
        {n}
      </span>
      <span className={cn("invisible min-w-0 flex-1 pr-6 pl-3", wrap ? "break-words whitespace-pre-wrap" : "whitespace-pre")}>{text || " "}</span>
    </div>
  );
});

export function TextEditor({ d, readOnly, onCopied }: { d: Detail; readOnly: boolean; onCopied?: (key: string) => void }) {
  const router = useRouter();
  const phone = useMediaQuery("(max-width: 767px)");
  const kind = fileKind(d.name, d.contentType);
  const markdown = kind === "markdown";
  const sheet = isSheet(d.name);
  const mac = useShortcutLabel().startsWith("⌘");
  const [doc, setDoc] = useState<Doc | null>(null);
  const [loadError, setLoadError] = useState<ApiError | Error | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [saveError, setSaveError] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [view, setView] = useState<View>(markdown ? "split" : sheet ? "preview" : "write");
  const [wrap, setWrap] = useState(kind !== "code" && !sheet);
  const [copying, setCopying] = useState(false);
  const [, tick] = useState(0);
  const etag = useRef("");
  const saving = useRef<Promise<boolean> | null>(null);
  const handedOver = useRef(false);
  const latest = useRef({ value, saved, doc, status });
  latest.current = { value, saved, doc, status };
  const dirty = !readOnly && value !== saved;

  useEffect(() => {
    let live = true;
    setLoadError(null);
    api<Doc>(`/edit/text?bucket=${d.bucket.id}&key=${encodeURIComponent(d.key)}`).then(
      (r) => {
        if (!live) return;
        handedOver.current = false;
        etag.current = r.etag;
        setDoc(r);
        setValue(r.text);
        setSaved(r.text);
        setStatus("idle");
      },
      (e) => live && setLoadError(e),
    );
    return () => {
      live = false;
    };
  }, [d.bucket.id, d.key, attempt]);

  const save = useCallback(
    (opts: { force?: boolean } = {}): Promise<boolean> => {
      if (saving.current) return saving.current;
      const { value: text, doc: current } = latest.current;
      if (!current || readOnly) return Promise.resolve(false);
      setStatus("saving");
      setSaveError("");
      const run = api<{ etag: string; lastModified: number }>("/edit/text", {
        body: { bucket: d.bucket.id, key: d.key, text, baseEtag: etag.current, eol: current.eol, bom: current.bom, force: opts.force === true },
      })
        .then(
          (r) => {
            etag.current = r.etag;
            setSaved(text);
            setSavedAt(Date.now());
            setStatus("saved");
            return true;
          },
          (e) => {
            if (e instanceof ApiError && e.code === "edit_conflict") setStatus("conflict");
            else {
              setStatus("error");
              setSaveError(errorText(e));
            }
            return false;
          },
        )
        .finally(() => {
          saving.current = null;
        });
      saving.current = run;
      return run;
    },
    [d.bucket.id, d.key, readOnly],
  );

  const history = !!doc?.versioning;
  // With history off a save can't be taken back, so nothing is saved while the person is still typing.
  useEffect(() => {
    if (!dirty || !history || status === "saving" || status === "conflict" || status === "error") return;
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [dirty, history, value, status, save]);

  const saveCopy = async () => {
    const { value: text, doc: current } = latest.current;
    if (!current || readOnly || copying) return;
    setCopying(true);
    try {
      const r = await api<{ key: string; name: string }>("/edit/text/copy", { body: { bucket: d.bucket.id, key: d.key, text, eol: current.eol, bom: current.bom } });
      handedOver.current = true;
      toast.ok(`Saved as ${r.name}`, { description: `${d.name} is unchanged.` });
      onCopied?.(r.key);
    } catch (e) {
      toast.error("Couldn’t save a copy", { description: `${errorText(e)} Your text is still here.` });
    } finally {
      setCopying(false);
    }
  };

  useEffect(() => {
    if (status !== "saved") return;
    const t = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, [status]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === KEYS.save) {
        e.preventDefault();
        if (latest.current.value !== latest.current.saved && latest.current.status !== "conflict") void save();
      }
    };
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (latest.current.value === latest.current.saved || readOnly) return;
      e.preventDefault();
      e.returnValue = "";
    };
    // Links inside the app would drop unsaved text, so save first and then follow them.
    const onClick = (e: MouseEvent) => {
      if (readOnly || latest.current.value === latest.current.saved || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin || a.getAttribute("href")!.startsWith("#")) return;
      e.preventDefault();
      e.stopPropagation();
      const href = a.getAttribute("href")!;
      setLeaving(true);
      void save().then((ok) => {
        setLeaving(false);
        if (ok) router.push(href);
      });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [save, router, readOnly]);

  useEffect(
    () => () => {
      const { value: text, saved: last, doc: current, status: s } = latest.current;
      if (readOnly || !current || text === last || s === "conflict" || handedOver.current) return;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const link = getLinkToken();
      if (link) headers["x-drey-link"] = link;
      const body = JSON.stringify({ bucket: d.bucket.id, key: d.key, text, baseEtag: etag.current, eol: current.eol, bom: current.bom });
      // Browsers refuse keepalive bodies over 64 KB, so larger text goes as a normal request.
      void fetch("/api/v1/edit/text", { method: "POST", keepalive: new Blob([body]).size < 60_000, credentials: "same-origin", headers, body }).catch(() => undefined);
    },
    [d.bucket.id, d.key, readOnly],
  );

  const deferred = useDeferredValue(value);
  const lines = useMemo(() => deferred.split("\n"), [deferred]);
  const gutter = `calc(${Math.max(2, String(lines.length).length)}ch + 28px)`;
  const preview = useMemo(
    () => (view === "write" ? null : markdown ? <Markdown source={deferred} /> : sheet ? <SheetTable name={d.name} source={deferred} /> : null),
    [markdown, sheet, d.name, view, deferred],
  );
  const shownView: View = phone && view === "split" ? "write" : view;

  if (loadError) {
    const code = loadError instanceof ApiError ? loadError.code : undefined;
    if (code === "not_text" || code === "too_big") return <NoPreview d={d} reason={loadError.message} />;
    return (
      <div className="mx-auto w-full max-w-[640px] p-6 max-md:p-4">
        <Banner
          tone="bad"
          title="Couldn’t open the text"
          action={
            <Button size="sm" type="button" icon="refresh" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {loadError.message}
        </Banner>
      </div>
    );
  }

  if (!doc) {
    return (
      <LoadingRegion label="Opening the text" className="flex h-full min-h-0 w-full flex-1 flex-col">
        <div className="flex min-h-12 shrink-0 items-center gap-3 border-b border-line bg-paper px-4 py-2 max-md:px-3">
          <Skeleton className="h-3 w-12 max-md:hidden" />
          <Skeleton className="h-3 w-40" />
          <span className="flex-1" />
          <Skeleton className="h-8 w-16 rounded-[8px]" />
          <Skeleton className="h-8 w-20 rounded-[8px]" />
        </div>
        <div className="min-h-0 flex-1 bg-surface px-6 py-5">
          <SkeletonLines lines={10} first="h-3" rest="h-3" />
        </div>
      </LoadingRegion>
    );
  }

  const statusLine = readOnly ? (
    <>
      <Icon name="eye" size={16} />
      You can read this file but not change it
    </>
  ) : leaving ? (
    <>
      <Spinner size={14} />
      Saving before you go
    </>
  ) : status === "saving" ? (
    <>
      <Spinner size={14} />
      Saving
    </>
  ) : dirty ? (
    <>
      <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
      Unsaved changes
    </>
  ) : status === "saved" && savedAt ? (
    <>
      <Icon name="ok" size={16} className="text-ok motion-safe:animate-tick" />
      Saved to your storage {formatRelative(savedAt)}
    </>
  ) : (
    <>Last changed {formatWhen(doc.lastModified, { style: "sentence" })}</>
  );

  const writePane = (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-auto bg-surface has-[textarea:focus-visible]:shadow-[inset_0_0_0_2px_var(--color-focus)]">
      <div className={cn("relative min-h-full font-mono text-[14px]/[1.8] [tab-size:4] max-md:text-[16px]/[1.6]", wrap ? "w-full" : "w-max min-w-full")}>
        <div aria-hidden="true" className="py-5">
          {lines.map((text, i) => (
            <Line key={i} n={i + 1} text={text} wrap={wrap} gutter={gutter} />
          ))}
        </div>
        <textarea
          aria-label={`Contents of ${d.name}`}
          value={value}
          readOnly={readOnly}
          onChange={(e) => {
            setValue(e.target.value);
            if (status === "saved" || status === "idle") setStatus("idle");
          }}
          wrap={wrap ? "soft" : "off"}
          spellCheck={markdown || kind === "text"}
          autoCapitalize="off"
          autoCorrect="off"
          className={cn(
            "absolute inset-y-0 right-0 m-0 h-full min-h-0 w-auto max-w-none resize-none overflow-hidden rounded-none border-0 bg-transparent py-5 pr-6 pl-3 font-mono text-[14px]/[1.8] text-ink caret-ink shadow-none outline-none [tab-size:4] focus-visible:shadow-none max-md:text-[16px]/[1.6]",
            wrap ? "break-words whitespace-pre-wrap" : "whitespace-pre",
          )}
          style={{ left: gutter }}
        />
      </div>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-paper px-4 py-2 max-md:px-3">
        <p className="text-label tracking-[0.06em] text-muted uppercase max-md:hidden">{LABEL[kind] ?? "Text"}</p>
        {sheet && (
          <Segmented<View>
            aria-label="Show as"
            value={shownView}
            onValueChange={setView}
            options={[
              { value: "preview", label: "Table" },
              { value: "write", label: "Text" },
            ]}
          />
        )}
        {markdown && (
          <Segmented<View>
            aria-label="Editor view"
            value={shownView}
            onValueChange={setView}
            options={
              phone
                ? [
                    { value: "write", label: "Write" },
                    { value: "preview", label: "Preview" },
                  ]
                : [
                    { value: "write", label: "Write" },
                    { value: "split", label: "Side by side" },
                    { value: "preview", label: "Preview" },
                  ]
            }
          />
        )}
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-small text-muted" aria-live="polite">
          {statusLine}
        </p>
        {!(sheet && shownView === "preview") && (
          <Menu
            trigger={
              <Button size="sm" variant="ghost" iconEnd="chev-d">
                View
              </Button>
            }
            align="end"
            items={[{ label: wrap ? "Don’t wrap long lines" : "Wrap long lines", icon: "list", onSelect: () => setWrap((w) => !w) }]}
          />
        )}
        {!readOnly && !doc.versioning && doc.copy && (
          <Button size="sm" type="button" icon="copy" disabled={!dirty || status === "saving"} loading={copying} onClick={() => void saveCopy()}>
            Save as a copy
          </Button>
        )}
        {!readOnly && (
          <Button
            size="sm"
            type="button"
            icon="check"
            loading={status === "saving"}
            disabled={!dirty || status === "conflict"}
            onClick={() => void save()}
            className="gap-2"
          >
            Save
            <Kbd className="max-md:hidden">{mac ? "⌘S" : "Ctrl S"}</Kbd>
          </Button>
        )}
      </div>

      {(status === "conflict" || status === "error" || (!readOnly && !doc.versioning)) && (
        <div className="shrink-0 space-y-2 border-b border-line bg-paper px-4 py-3 max-md:px-3">
          {status === "conflict" && (
            <Banner
              tone="warn"
              title="This file changed somewhere else"
              action={
                <>
                  <Button size="sm" type="button" onClick={() => setAttempt((n) => n + 1)}>
                    Load the newer one
                  </Button>
                  <Button size="sm" type="button" onClick={() => void save({ force: true })}>
                    Keep mine
                  </Button>
                </>
              }
            >
              Someone saved a newer version after you opened it. Load theirs to drop your edits, or keep yours to replace it.
            </Banner>
          )}
          {status === "error" && (
            <Banner
              tone="bad"
              title="Couldn’t save"
              action={
                <Button size="sm" type="button" icon="refresh" onClick={() => void save()}>
                  Try again
                </Button>
              }
            >
              {saveError} Your text is still here.
            </Banner>
          )}
          {!readOnly && !doc.versioning && status !== "conflict" && status !== "error" && (
            <Banner tone="info">
              History is off for this storage, so Save replaces the file and older text can’t be brought back.
              {doc.copy && " Save as a copy keeps this file as it is and puts your changes in a new one beside it."}
            </Banner>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {shownView !== "preview" && writePane}
        {sheet && shownView !== "write" && <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">{preview}</div>}
        {markdown && shownView !== "write" && (
          <div className={cn("min-h-0 min-w-0 flex-1 overflow-auto bg-paper px-9 py-6 max-md:px-4", shownView === "split" && "border-l border-line")}>
            <p className="mb-3 text-label tracking-[0.06em] text-muted uppercase">Preview</p>
            {preview}
          </div>
        )}
      </div>
    </div>
  );
}
