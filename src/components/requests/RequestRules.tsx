"use client";

import { useState } from "react";
import { formatBytes } from "@/client/format";
import { Button, Field, Icon, IconButton, Input, Select } from "@/components/ui";
import type { FileRequest, RequestActions } from "./RequestManage";

const MB = 1024 ** 2;
const GB = 1024 * MB;

export const FILE_LIMITS: [number, string][] = [
  [0, "No limit"],
  [100 * MB, "100 MB"],
  [GB, "1 GB"],
  [5 * GB, "5 GB"],
  [20 * GB, "20 GB"],
];

export const TOTAL_LIMITS: [number, string][] = [
  [0, "No total"],
  [GB, "1 GB"],
  [5 * GB, "5 GB"],
  [20 * GB, "20 GB"],
  [50 * GB, "50 GB"],
  [100 * GB, "100 GB"],
  [500 * GB, "500 GB"],
];

function withCurrent(options: [number, string][], current: number) {
  return options.some(([v]) => v === current) ? options : [...options, [current, formatBytes(current)] as [number, string]].sort((a, b) => a[0] - b[0]);
}

export function totalProblem(fileLimit: number, total: number): { text: string; raiseTo: number | null } | null {
  if (!total || !fileLimit || total >= fileLimit) return null;
  const next = TOTAL_LIMITS.find(([v]) => v >= fileLimit)?.[0] ?? null;
  return { text: `The total can't be smaller than the ${formatBytes(fileLimit)} limit for each file.`, raiseTo: next };
}

export function LimitFields({
  fileLimit,
  total,
  onFileLimit,
  onTotal,
  received,
  disabled,
}: {
  fileLimit: number;
  total: number;
  onFileLimit: (v: number) => void;
  onTotal: (v: number) => void;
  received?: number;
  disabled?: boolean;
}) {
  const problem = totalProblem(fileLimit, total);
  const full = received !== undefined && total > 0 && received >= total;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Size limit for each file" hint={fileLimit ? "Bigger files are refused before they upload." : "People can send files of any size."}>
        <Select block value={String(fileLimit)} disabled={disabled} onChange={(e) => onFileLimit(Number(e.target.value))}>
          {withCurrent(FILE_LIMITS, fileLimit).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Total for this request"
        hint={
          full
            ? `${formatBytes(received!)} has already arrived, so nothing more fits until you raise it.`
            : total
              ? `Once ${formatBytes(total)} has arrived, the page stops taking files.${received ? ` ${formatBytes(received)} so far.` : ""}`
              : "No cap on how much arrives in all."
        }
        error={problem?.text}
        fix={
          problem?.raiseTo ? (
            <Button size="sm" type="button" variant="ghost" onClick={() => onTotal(problem.raiseTo!)}>
              Use {formatBytes(problem.raiseTo)}
            </Button>
          ) : undefined
        }
      >
        <Select block value={String(total)} disabled={disabled} onChange={(e) => onTotal(Number(e.target.value))}>
          {withCurrent(TOTAL_LIMITS, total).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

function PasswordRule({ request, actions }: { request: FileRequest; actions: RequestActions }) {
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const has = request.hasPassword;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await actions.update({ password: value }, "password", has ? "Password changed" : "Password added")) {
      setEditing(false);
      setValue("");
    }
  };

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-col gap-3 motion-safe:animate-rise-in">
        <Field label={has ? "New password" : "Password"} hint={has ? "People who opened the page before need the new one. Tell them yourself." : "People need it to open the page. Tell them yourself."}>
          <Input
            type={show ? "text" : "password"}
            icon="key-lock"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="new-password"
            maxLength={200}
            required
            autoFocus
            end={<IconButton dense variant="ghost" icon={show ? "eye-off" : "eye"} label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)} />}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" icon="check" disabled={!value.trim()} loading={actions.busy === "password"}>
            Save password
          </Button>
          <Button type="button" variant="ghost" onClick={() => (setEditing(false), setValue(""))}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="inline-flex min-w-0 flex-1 items-center gap-2 text-small text-ink">
          <Icon name={has ? "locked" : "unlock"} size={16} className="shrink-0 text-muted" />
          {has ? "Password on. People need it to open the page." : "No password. Anyone with the link can open the page."}
        </span>
        <Button size="sm" type="button" icon="key-lock" onClick={() => (setEditing(true), setConfirmRemove(false))}>
          {has ? "Change" : "Add password"}
        </Button>
        {has && !confirmRemove && (
          <Button size="sm" type="button" variant="ghost" onClick={() => setConfirmRemove(true)}>
            Remove
          </Button>
        )}
      </div>
      {has && confirmRemove && (
        <div role="group" aria-label="Remove the password" className="flex flex-wrap items-center gap-2 rounded-md bg-sunken px-3 py-2 motion-safe:animate-rise-in">
          <span className="min-w-0 flex-1 text-small text-ink">Anyone with the link will be able to send files without a password.</span>
          <Button size="sm" type="button" variant="ghost" onClick={() => setConfirmRemove(false)}>
            Keep it
          </Button>
          <Button
            size="sm"
            type="button"
            loading={actions.busy === "password"}
            onClick={async () => {
              if (await actions.update({ password: null }, "password", "Password removed")) setConfirmRemove(false);
            }}
          >
            Remove password
          </Button>
        </div>
      )}
    </div>
  );
}

function LimitsRule({ request, actions }: { request: FileRequest; actions: RequestActions }) {
  const [fileLimit, setFileLimit] = useState(request.maxFileBytes ?? 0);
  const [total, setTotal] = useState(request.maxTotalBytes ?? 0);
  const changed = fileLimit !== (request.maxFileBytes ?? 0) || total !== (request.maxTotalBytes ?? 0);
  const problem = totalProblem(fileLimit, total);
  return (
    <div className="flex flex-col gap-3">
      <LimitFields fileLimit={fileLimit} total={total} onFileLimit={setFileLimit} onTotal={setTotal} received={request.bytes} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={!changed || !!problem}
          loading={actions.busy === "limits"}
          onClick={() => void actions.update({ maxFileBytes: fileLimit || null, maxTotalBytes: total || null }, "limits", "Limits saved")}
        >
          Save limits
        </Button>
        {changed && (
          <Button type="button" variant="ghost" onClick={() => (setFileLimit(request.maxFileBytes ?? 0), setTotal(request.maxTotalBytes ?? 0))}>
            Undo changes
          </Button>
        )}
      </div>
    </div>
  );
}

export function RequestRules({ request, actions }: { request: FileRequest; actions: RequestActions }) {
  return (
    <section aria-label="Password and limits" className="flex flex-col gap-4 rounded-lg border border-line p-4">
      <PasswordRule request={request} actions={actions} />
      <div className="border-t border-line pt-4">
        <LimitsRule key={`${request.maxFileBytes}:${request.maxTotalBytes}`} request={request} actions={actions} />
      </div>
    </section>
  );
}
