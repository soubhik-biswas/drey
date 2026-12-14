"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { api, errorText } from "@/client/api";
import { formatWhen } from "@/client/format";
import { usePageClock } from "@/client/page-clock";
import { Banner, Button } from "@/components/ui";
import { useAccessSummary } from "./AccessTabs";
import { putAway, stillShown, unseenAnswers, type Answer, type AskedRequest, type RequestUpdates as RequestUpdatesSent } from "./request-updates";

export function AccessInbox() {
  const s = useAccessSummary();
  const clock = usePageClock();
  // A banner that is there when the page opens stays put; one that turns up later rises in.
  const [first] = useState(s);
  if (!s) return null;
  const { requests, reports, review } = s;
  if (!requests && !reports && !review.due) return null;
  return (
    <div className="flex flex-col gap-2">
      {reports > 0 && (
        <Banner
          tone="warn"
          still={!!first?.reports}
          title={reports === 1 ? "Someone reported one of your links" : `${reports} reports about your links`}
          action={
            <Button size="sm" href="/access/reports">
              Look at {reports === 1 ? "it" : "them"}
            </Button>
          }
        >
          You can pause a link at once while you check.
        </Banner>
      )}
      {requests > 0 && (
        <Banner
          tone="info"
          still={!!first?.requests}
          title={requests === 1 ? "1 person asked for access" : `${requests} people asked for access`}
          action={
            <Button size="sm" href="/access/requests">
              See requests
            </Button>
          }
        >
          Say yes with a role and an end date, or say no.
        </Banner>
      )}
      {review.due && (
        <Banner
          tone="neutral"
          still={!!first?.review.due}
          title="Time to check who has access"
          action={
            <Button size="sm" href="/access">
              Start review
            </Button>
          }
        >
          {review.doneAt
            ? `Your last review was ${formatWhen(review.doneAt, { style: "sentence", ...clock })}.`
            : "It takes a minute: keep what’s still needed, end the rest."}
        </Banner>
      )}
    </div>
  );
}

const Sent = createContext<RequestUpdatesSent | null>(null);

// The answers read while the page was drawn, so they are in place before the list under them.
export function RequestUpdatesSeed({ value, children }: { value: RequestUpdatesSent | null; children: React.ReactNode }) {
  return <Sent.Provider value={value}>{children}</Sent.Provider>;
}

export function RequestUpdates() {
  const sent = useContext(Sent);
  const clock = usePageClock();
  const [items, setItems] = useState<Answer[]>(() => stillShown(sent?.requests ?? []));
  const [first] = useState(items);
  const [owner, setOwner] = useState(sent?.ownerName ?? "The owner");
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api<{ ownerName: string | null; requests: AskedRequest[] }>("/access/requests/mine").then(
      (r) => {
        if (!live) return;
        if (r.ownerName) setOwner(r.ownerName);
        setItems(unseenAnswers(r.requests));
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  if (!items.length) return null;
  const dismiss = async () => {
    setError("");
    try {
      const ids = items.map((i) => i.id);
      await api("/access/requests/seen", { body: { ids } });
      putAway(ids);
      setItems([]);
    } catch (err) {
      setError(errorText(err));
    }
  };
  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      {items.slice(0, 3).map((i) => (
        <Banner
          key={i.id}
          tone={i.status === "approved" ? "ok" : "neutral"}
          still={first.some((f) => f.id === i.id)}
          title={i.status === "approved" ? `${owner} said yes to ${i.targetName}` : `${owner} said no to ${i.targetName}`}
        >
          {i.status === "approved" ? "It’s in your list below." : "You can ask again from the folder if something changed."}
          {i.decidedAt ? ` Answered ${formatWhen(i.decidedAt, { style: "sentence", ...clock })}.` : ""}
        </Banner>
      ))}
      <div className="flex items-center gap-3">
        <Button size="sm" type="button" variant="ghost" icon="check" onClick={() => void dismiss()}>
          Got it
        </Button>
        {error && <span className="text-small text-bad">{error}</span>}
      </div>
    </div>
  );
}
