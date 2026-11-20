import { ROLE_LABEL, formatEnds } from "@/client/format";
import { Avatar, Button, Icon } from "@/components/ui";

export type ShareSummary = {
  id: number;
  kind: "link" | "user";
  role: string;
  endsAt: number | null;
  person: { name: string | null; email: string | null } | null;
};

export function AccessList({ shares, onShare }: { shares: ShareSummary[]; onShare?: () => void }) {
  return (
    <div>
      {shares.length ? (
        <ul className="m-0 list-none p-0">
          {shares.map((s) => {
            const who = s.kind === "link" ? "Link" : (s.person?.name ?? s.person?.email ?? "Someone");
            return (
              <li key={s.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0">
                {s.kind === "link" ? (
                  <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-selected text-link">
                    <Icon name="link" size={16} />
                  </span>
                ) : (
                  <Avatar name={who} seed={s.person?.email ?? who} size="sm" decorative />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold ellipsis">{who}</span>
                  <span className="block text-small text-muted">
                    {ROLE_LABEL[s.role] ?? s.role} · {s.endsAt ? formatEnds(s.endsAt) : "No end date"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-body text-muted">Not shared yet.</p>
      )}
      {onShare && (
        <Button type="button" block icon="share" className="mt-3" onClick={onShare}>
          Share
        </Button>
      )}
    </div>
  );
}
