"use client";

import { useEffect, useRef, useState } from "react";
import { destinationOf, FOLDER_NAME_MAX, reorder, withFolder } from "@/lib/organise/rows";
import { RECIPES } from "@/lib/organise/templates";
import type { Rule } from "@/lib/organise/types";
import { recipePainter } from "@/client/organise/start-art";
import type { Theme } from "@/client/organise/stage";
import { Art } from "./Art";
import type { Organiser } from "./useOrganiser";

const HINT = "Not sure what that means yet. Try: put screenshots in their own folder";
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function FolderInput({ rule, name, onName }: { rule: Rule; name: string; onName: (name: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(name);
  useEffect(() => {
    if (document.activeElement !== ref.current) setDraft(name);
  }, [name]);
  return (
    <input
      ref={ref}
      className="so-rule-to"
      type="text"
      autoComplete="off"
      maxLength={FOLDER_NAME_MAX}
      aria-label={`Folder for ${rule.name.toLowerCase()}`}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (e.target.value.trim()) onName(e.target.value);
      }}
      onBlur={() => setDraft(name)}
    />
  );
}

export function PlanSide({ o, theme, onSay }: { o: Organiser; theme: Theme; onSay: (lead: string) => void }) {
  const [text, setText] = useState("");
  const [hint, setHint] = useState("");
  const rows = useRef(new Map<string, HTMLDivElement>());
  const drag = useRef<{ i: number; y: number; h: number; j: number } | null>(null);
  const focusGrip = useRef<string | null>(null);
  const { rules } = o;
  const n = rules.length;

  useEffect(() => {
    const id = focusGrip.current;
    if (!id) return;
    focusGrip.current = null;
    rows.current.get(id)?.querySelector<HTMLButtonElement>(".so-grip")?.focus({ preventScroll: true });
  }, [rules]);

  const change = (rule: Rule, next: Rule) => o.setRules(rules.map((r) => (r === rule ? next : r)));
  const rowAt = (i: number) => rows.current.get(rules[i]?.id);

  const add = () => {
    if (!text.trim()) return;
    const result = o.describe(text);
    if (!result.ok) return setHint(HINT);
    setText("");
    setHint("");
    onSay("Rule added. ");
  };

  const settle = () => {
    for (const el of rows.current.values()) {
      el.style.transform = "";
      el.removeAttribute("data-drag");
    }
  };

  return (
    <div className="so-plan" data-so="plan">
      {o.message && (
        <p className="so-msg" role="alert">
          {o.message}
        </p>
      )}
      <h2 className="so-label">Recipes</h2>
      <div className="so-recipes">
        {RECIPES.map((r) => (
          <button
            key={r.id}
            type="button"
            className="so-recipe"
            data-recipe={r.id}
            aria-pressed={o.recipeId === r.id}
            onClick={() => {
              o.pickRecipe(r.id);
              setHint("");
              onSay(`${r.name} recipe. `);
            }}
          >
            <Art paint={recipePainter(r.id)} theme={theme} />
            <span>{r.name.replace("-", "‑")}</span>
          </button>
        ))}
      </div>
      <label className="so-label" htmlFor="so-describe">
        Describe it
      </label>
      <div className="so-describe">
        <input
          className="so-input"
          id="so-describe"
          data-so="describe"
          type="text"
          autoComplete="off"
          placeholder="put screenshots in their own folder"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
        />
        <button type="button" className="so-btn so-btn-ic" data-so="describe-add" aria-label="Add this as a rule" onClick={add}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <p className="so-hint" data-so="hint" role="status">
        {hint}
      </p>
      <h2 className="so-label">Rules, first match wins</h2>
      <div className="so-rules" data-so="rules">
        {rules.map((rule, i) => {
          const dest = destinationOf(rule);
          const kind = rule.name.toLowerCase();
          return (
            <div
              key={rule.id}
              className="so-rule"
              data-so="rule"
              data-off={!rule.enabled}
              ref={(el) => {
                if (el) rows.current.set(rule.id, el);
                else rows.current.delete(rule.id);
              }}
            >
              <button
                type="button"
                className="so-grip"
                aria-label={`Reorder the ${kind} rule, position ${i + 1} of ${n}. Arrow keys move it.`}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                  e.preventDefault();
                  const j = i + (e.key === "ArrowUp" ? -1 : 1);
                  if (j < 0 || j >= n) return;
                  focusGrip.current = rule.id;
                  o.setRules(reorder(rules, i, j));
                }}
                onPointerDown={(e) => {
                  const row = rowAt(i);
                  if (e.button || !row) return;
                  drag.current = { i, y: e.clientY, h: row.offsetHeight + 6, j: i };
                  e.currentTarget.setPointerCapture(e.pointerId);
                  row.setAttribute("data-drag", "true");
                  e.preventDefault();
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  const row = rowAt(i);
                  if (!d || !row) return;
                  const dy = e.clientY - d.y;
                  d.j = clamp(i + Math.round(dy / d.h), 0, n - 1);
                  row.style.transform = `translate3d(0,${clamp(dy, -i * d.h, (n - 1 - i) * d.h).toFixed(1)}px,0)`;
                  rules.forEach((_, k) => {
                    const other = rowAt(k);
                    if (k === i || !other) return;
                    other.style.transform = k > i && k <= d.j ? `translate3d(0,${-d.h}px,0)` : k < i && k >= d.j ? `translate3d(0,${d.h}px,0)` : "";
                  });
                }}
                onPointerUp={() => {
                  const d = drag.current;
                  if (!d) return;
                  drag.current = null;
                  settle();
                  if (d.j !== i) o.setRules(reorder(rules, i, d.j));
                }}
                onPointerCancel={() => {
                  drag.current = null;
                  settle();
                }}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                </svg>
              </button>
              <span className="so-rule-k">{rule.name}</span>
              <svg className="so-rule-ar" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3 8h9M9 4.5 12.5 8 9 11.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {dest?.kind === "folder" ? <FolderInput rule={rule} name={dest.name} onName={(name) => change(rule, withFolder(rule, name))} /> : <span className="so-rule-fixed">{dest?.label}</span>}
              <button type="button" className="so-switch" role="switch" aria-checked={rule.enabled} aria-label={`${rule.name} rule`} onClick={() => change(rule, { ...rule, enabled: !rule.enabled })}>
                <span />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
