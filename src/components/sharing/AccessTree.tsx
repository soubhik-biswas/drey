"use client";

import { useMemo, useState } from "react";
import { Badge, Button, Icon } from "@/components/ui";
import { buildAccessTree, coveredBy, coverNote, type AccessItem, type AccessNode } from "./access-tree";
import { EndDateChoice } from "./EndDateChoice";
import { PausedMark } from "./PausedMark";
import { EndSharingConfirm, RoleSelect, useShareActions } from "./ShareManage";
import { endsPhrase, isOver, roleOf } from "./text";

const GUIDE = "m-0 ml-2 list-none border-l border-line p-0 pl-3 sm:ml-3 sm:pl-4";

export function AccessRow({
  item,
  label,
  all,
  onChange,
  who,
  invite,
}: {
  item: AccessItem;
  label: string;
  all: AccessItem[];
  onChange: () => void;
  who?: string;
  invite?: boolean;
}) {
  const actions = useShareActions(item, onChange);
  const [panel, setPanel] = useState<"ends" | "stop" | null>(null);
  const over = isOver(item);
  const readOnly = !!item.via;
  const note = coverNote(item, coveredBy(all, item.bucketId, item.target, { except: item.id }));
  const toggle = (p: "ends" | "stop") => setPanel(panel === p ? null : p);

  return (
    <div className="py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-56 items-start gap-2.5">
          <Icon name={item.targetType === "file" ? "file" : "folder"} size={16} className="mt-0.5 shrink-0 text-muted" />
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-ink [overflow-wrap:anywhere]" title={`${item.bucketName ?? ""}/${item.target}`}>
                {label}
              </span>
              {item.status === "pending" && !invite && <Badge tone="warn">Invite pending</Badge>}
              {item.status === "paused" && <PausedMark />}
              {over && <Badge tone="bad">Ended</Badge>}
              {item.via && (
                <a href="#groups" className="hit-area rounded-full no-underline" title={`Shared with the ${item.via.group.name} group. Change it under Groups.`}>
                  <Badge tone="shared" icon="group">
                    via {item.via.group.name}
                  </Badge>
                </a>
              )}
            </span>
            {note && (
              <span className="mt-0.5 block text-caption text-muted">
                {note.text}
                {note.endable && !readOnly && panel !== "stop" && (
                  <>
                    {" "}
                    <button type="button" className="hit-area rounded-xs font-semibold text-link underline underline-offset-2" onClick={() => setPanel("stop")}>
                      End this one
                    </button>
                  </>
                )}
              </span>
            )}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:pl-6.5">
          {readOnly || over ? <Badge>{roleOf(item.role)}</Badge> : <RoleSelect share={item} actions={actions} size="sm" />}
          {readOnly ? (
            <span className="text-small text-muted">{endsPhrase(item)}</span>
          ) : (
            <>
              {over && <span className="text-small text-muted">{endsPhrase(item)}</span>}
              <Button type="button" size="sm" variant="ghost" icon="clock-end" aria-expanded={panel === "ends"} onClick={() => toggle("ends")}>
                {over ? "Extend…" : endsPhrase(item)}
              </Button>
              {!over && (
                <Button type="button" size="sm" variant="ghost" icon="link-off" aria-expanded={panel === "stop"} onClick={() => toggle("stop")}>
                  End sharing…
                </Button>
              )}
            </>
          )}
        </span>
      </div>
      {panel === "ends" && (
        <div className="mt-2 rounded-lg border border-line bg-paper p-4 motion-safe:animate-rise-in">
          <EndDateChoice
            label={over ? "Turn access back on until" : "Access ends"}
            endsAt={item.endsAt}
            busy={actions.busy === "ends"}
            onSave={async (endsAt) => {
              const ok = await actions.setEnds(endsAt);
              if (ok) setPanel(null);
              return ok;
            }}
          />
        </div>
      )}
      {panel === "stop" && (
        <div className="mt-2">
          <EndSharingConfirm share={item} actions={actions} title={who ? `End ${who}’s access to ${label}?` : `End access to ${label}?`} onCancel={() => setPanel(null)} />
        </div>
      )}
      {actions.error && (
        <p role="alert" className="mt-2 flex items-center gap-1.5 text-small text-bad">
          <Icon name="error" size={16} />
          {actions.error}
        </p>
      )}
    </div>
  );
}

type RowProps = { all: AccessItem[]; onChange: () => void; who?: string; invite?: boolean };

function Branch({ node, ...rest }: { node: AccessNode } & RowProps) {
  return (
    <li>
      {node.items.map((i) => (
        <AccessRow key={i.id} item={i} label={node.label} {...rest} />
      ))}
      {node.children.length > 0 && (
        <ul className={GUIDE}>
          {node.children.map((c) => (
            <Branch key={c.path} node={c} {...rest} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function AccessTree({ items, ...rest }: { items: AccessItem[] } & Omit<RowProps, "all">) {
  const tree = useMemo(() => buildAccessTree(items), [items]);
  return (
    <div className="flex flex-col gap-4">
      {tree.map((root) => (
        <section key={root.bucketId} aria-label={`In ${root.bucketName}`}>
          <p className="flex items-center gap-2 text-small font-semibold text-ink">
            <Icon name="drive" size={16} className="shrink-0 text-muted" />
            <span className="[overflow-wrap:anywhere]">{root.bucketName}</span>
          </p>
          {root.items.map((i) => (
            <AccessRow key={i.id} item={i} label={`Everything in ${root.bucketName}`} all={items} {...rest} />
          ))}
          {root.children.length > 0 && (
            <ul className={`mt-1 ${GUIDE}`}>
              {root.children.map((c) => (
                <Branch key={c.path} node={c} all={items} {...rest} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
