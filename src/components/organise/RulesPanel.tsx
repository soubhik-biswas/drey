"use client";

import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Badge, Banner, Button, Chip, IconButton, Switch, Textarea, cn, toast } from "@/components/ui";
import { reflow } from "@/client/motion";
import { describeRule } from "@/lib/organise/engine";
import { readRules, type Reading } from "@/lib/organise/language";
import { RECIPES } from "@/lib/organise/templates";
import type { Plan, Rule, RulePack } from "@/lib/organise/types";
import { downloadPack, packFromFile, packLink } from "@/client/organise/share";
import { RuleEditor } from "./RuleEditor";
import { plural } from "./labels";

const EXAMPLES = ["Put photos into folders by year and month", "Screenshots into Screenshots", "PDFs bigger than 20 MB into Big PDFs", "Files older than 2 years into Archive"];

let seq = 0;
const newId = () => `u${Date.now().toString(36)}${(++seq).toString(36)}`;

type Props = {
  pack: RulePack;
  recipeId: string | null;
  plan: Plan;
  onRecipe: (id: string) => void;
  onRules: (rules: Rule[], name?: string) => void;
  onPack: (p: RulePack) => void;
  disabled?: boolean;
};

export function RulesPanel({ pack, recipeId, plan, onRecipe, onRules, onPack, disabled }: Props) {
  const [text, setText] = useState("");
  const [readings, setReadings] = useState<Reading[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [importErrors, setImportErrors] = useState<string[] | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const recipe = RECIPES.find((r) => r.id === recipeId);

  const reorder = (next: Rule[]) => {
    const rows = list.current ? [...list.current.children] : [];
    reflow(rows, () => flushSync(() => onRules(next)));
  };
  const move = (i: number, by: number) => {
    const next = pack.rules.slice();
    const [r] = next.splice(i, 1);
    next.splice(i + by, 0, r);
    reorder(next);
  };

  const describe = (value = text) => {
    const r = readRules(value, newId);
    setReadings(r);
    const good = r.flatMap((x) => (x.rule ? [x.rule] : []));
    if (good.length) {
      onRules([...good, ...pack.rules], recipeId ? `${recipe?.name ?? "My"} rules` : pack.name);
      setText("");
    }
  };

  const share = async () => {
    const link = packLink(pack);
    if (!link) {
      toast("These rules are too long for a link", { description: "Use Save rules to share them as a file instead." });
      return;
    }
    try {
      await navigator.clipboard.writeText(link);
      toast("Link copied", { description: "Anyone who opens it gets these rules. Their files stay on their own computer.", tone: "ok" });
    } catch {
      toast("Couldn't copy the link", { description: "Your browser blocked the clipboard. Use Save rules instead.", tone: "bad" });
    }
  };

  return (
    <section aria-labelledby="rules-title" className="space-y-5">
      <div>
        <h2 id="rules-title" className="text-h3">
          Rules
        </h2>
        <p className="text-body text-muted">Rules run from top to bottom. The first one that matches a file decides where it goes.</p>
      </div>

      <div>
        <p className="mb-2 text-small font-semibold" id="recipes-label">
          Start from a recipe
        </p>
        <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="recipes-label">
          {RECIPES.map((r) => (
            <Chip key={r.id} selected={r.id === recipeId} aria-pressed={r.id === recipeId} onClick={() => onRecipe(r.id)} disabled={disabled}>
              {r.name}
            </Chip>
          ))}
        </div>
        {recipe && <p className="mt-2 text-small text-muted">{recipe.blurb}</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) describe();
        }}
      >
        <label htmlFor="describe" className="mb-2 block text-small font-semibold">
          Or say it in your own words
        </label>
        <Textarea
          id="describe"
          rows={2}
          value={text}
          disabled={disabled}
          placeholder="Put photos into folders by year and month"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (text.trim()) describe();
            }
          }}
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" icon="wand" disabled={disabled || !text.trim()}>
            Add as rules
          </Button>
          <span className="text-caption text-muted">Read on this device. One rule per line or sentence.</span>
        </div>
        {!text && !readings && (
          <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Examples">
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" disabled={disabled} className="hit-area rounded-full bg-sunken px-2.5 py-1 text-caption text-muted hover:text-ink" onClick={() => describe(ex)}>
                {ex}
              </button>
            ))}
          </div>
        )}
        {readings && (
          <div className="mt-3 space-y-2" aria-live="polite">
            {readings.map((r, i) =>
              r.rule ? (
                <Banner key={i} tone={r.unknown.length ? "warn" : "ok"} title={`Added: ${r.understood}`} onDismiss={() => setReadings((rs) => rs?.filter((_, j) => j !== i) ?? null)}>
                  {r.unknown.length > 0 && <>Not used: {r.unknown.map((w) => `“${w}”`).join(", ")}. Edit the rule if it missed something.</>}
                </Banner>
              ) : (
                <Banner key={i} tone="bad" title={`Couldn't make a rule from “${r.sentence}”`} onDismiss={() => setReadings((rs) => rs?.filter((_, j) => j !== i) ?? null)}>
                  Try naming the files and a folder, like “move invoices into Finance”.
                </Banner>
              ),
            )}
          </div>
        )}
      </form>

      <ol ref={list} className="space-y-2" aria-label="Rules in order">
        {pack.rules.map((r, i) => {
          const count = plan.byRule[r.id] ?? 0;
          const open = editing === r.id;
          return (
            <li key={r.id} className={cn("rounded-lg border border-line bg-surface p-3", !r.enabled && "opacity-60", open && "border-line-strong shadow-sm")}>
              <div className="flex items-center gap-2">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-sunken text-caption font-semibold text-muted">{i + 1}</span>
                <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 text-body font-semibold">
                  {r.name}
                  <Badge tone={count ? "link" : "neutral"}>{plural(count, "file")}</Badge>
                </p>
                <div className="-my-1 flex shrink-0 items-center">
                  <IconButton icon="edit" label={`Edit ${r.name}`} dense variant="ghost" disabled={disabled} onClick={() => setEditing(open ? null : r.id)} aria-expanded={open} />
                  <IconButton icon="chev-d" className="rotate-180" label={`Move ${r.name} up`} dense variant="ghost" disabled={disabled || i === 0} onClick={() => move(i, -1)} />
                  <IconButton icon="chev-d" label={`Move ${r.name} down`} dense variant="ghost" disabled={disabled || i === pack.rules.length - 1} onClick={() => move(i, 1)} />
                  <IconButton icon="close" label={`Remove ${r.name}`} dense variant="ghost" disabled={disabled} onClick={() => onRules(pack.rules.filter((x) => x.id !== r.id))} />
                  <Switch checked={r.enabled} disabled={disabled} onCheckedChange={(on) => onRules(pack.rules.map((x) => (x.id === r.id ? { ...x, enabled: on } : x)))} label={<span className="sr-only">Use {r.name}</span>} />
                </div>
              </div>
              <p className="mt-1 pl-8 text-small text-muted">{describeRule(r)}</p>
              {open && (
                <RuleEditor
                  rule={r}
                  onCancel={() => setEditing(null)}
                  onSave={(next) => {
                    onRules(pack.rules.map((x) => (x.id === r.id ? next : x)));
                    setEditing(null);
                  }}
                />
              )}
            </li>
          );
        })}
      </ol>
      {!pack.rules.length && <p className="rounded-lg border border-dashed border-line-strong p-4 text-body text-muted">No rules yet. Pick a recipe or say what you want above.</p>}

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          icon="plus"
          disabled={disabled || pack.rules.length >= 50}
          onClick={() => {
            const r: Rule = { id: newId(), name: "New rule", enabled: true, match: "all", when: [{ field: "kind", op: "is", value: ["document"] }], then: { type: "move", to: "Documents" } };
            onRules([...pack.rules, r]);
            setEditing(r.id);
          }}
        >
          Add a rule
        </Button>
        <Button size="sm" variant="ghost" icon="download" disabled={!pack.rules.length} onClick={() => downloadPack(pack)}>
          Save rules
        </Button>
        <Button size="sm" variant="ghost" icon="link" disabled={!pack.rules.length} onClick={share}>
          Copy link
        </Button>
        <Button size="sm" variant="ghost" icon="import" disabled={disabled} onClick={() => fileInput.current?.click()}>
          Open rules
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            const r = await packFromFile(f);
            if ("pack" in r) {
              setImportErrors(null);
              onPack(r.pack);
              toast(`Opened “${r.pack.name}”`, { description: plural(r.pack.rules.length, "rule"), tone: "ok" });
            } else setImportErrors(r.errors);
          }}
        />
      </div>
      {importErrors && (
        <Banner tone="bad" title="These rules can't be opened" onDismiss={() => setImportErrors(null)}>
          <ul className="list-disc pl-4">
            {importErrors.slice(0, 5).map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </Banner>
      )}
    </section>
  );
}
