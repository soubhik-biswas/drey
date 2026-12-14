"use client";

import { formatTime } from "@/client/format";
import { entryPercent, entryText, type Tray, type TrayEntry } from "@/client/tray";
import { Button, Icon, Progress, WaitMark, cn } from "@/components/ui";

const stateIcon = { done: "ok", failed: "error" } as const;

function noteOf(e: TrayEntry) {
  if (e.note) return e.note;
  if (e.undo?.until) return `Undo until ${formatTime(e.undo.until)}`;
  return null;
}

export function TrayRow({ e, t, beforeUndo }: { e: TrayEntry; t: Tray; beforeUndo?: () => void }) {
  const text = entryText(e);
  const note = noteOf(e);
  const percent = entryPercent(e);
  return (
    <li data-job={e.id} className={cn("border-t border-line px-4 py-2.5", e.state === "failed" && "bg-bad-tint")}>
      <div className="flex min-h-9 items-center gap-3">
        {e.state === "running" ? (
          <WaitMark size={18} className="text-muted" />
        ) : (
          <Icon name={stateIcon[e.state]} size={18} className={cn(e.state === "done" && "text-ok", e.state === "failed" && "text-bad")} />
        )}
        <div className="min-w-0 flex-1">
          <span className="block text-small font-medium text-ink ellipsis" title={text}>
            {text}
          </span>
          {note && <span className="block text-caption font-normal text-muted ellipsis">{note}</span>}
        </div>
        {e.undo && e.state === "done" ? (
          <Button type="button" size="sm" className="shrink-0 pointer-coarse:h-11" onClick={() => (beforeUndo?.(), t.undo(e.id))} aria-label={`Undo: ${e.title}`}>
            Undo
          </Button>
        ) : (
          e.state === "running" &&
          percent !== null && (
            <span aria-hidden="true" className="shrink-0 text-caption font-normal text-muted tnum">
              {percent}%
            </span>
          )
        )}
      </div>
      {e.state === "running" && <Progress value={percent} label={e.title} className="mt-2" />}
    </li>
  );
}
