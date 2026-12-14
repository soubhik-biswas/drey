"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, ApiError, errorText } from "@/client/api";
import { Banner, Button, EmptyState } from "@/components/ui";
import { PausedSkeleton } from "./loading";
import { PausedDeleteCard, type PausedDeleteItem } from "@/components/cost/PausedDelete";
import { usePublishTitle } from "@/components/shell/title-store";

export default function PausedDeletePage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const [item, setItem] = useState<PausedDeleteItem | null>(null);
  const [error, setError] = useState<{ message: string; missing: boolean } | null>(null);

  const load = () => {
    setError(null);
    api<{ item: PausedDeleteItem }>(`/paused-deletes/${id}`).then(
      (r) => setItem(r.item),
      (err) => setError({ message: errorText(err), missing: err instanceof ApiError && (err.status === 404 || err.status === 400) }),
    );
  };
  useEffect(load, [id]);
  usePublishTitle("Paused deletion");

  if (error?.missing) {
    return (
      <EmptyState
        pose="searching"
        drawKey="paused-missing"
        title="This one isn’t here any more"
        description="It may have been decided already. Everything waiting for you is listed in Settings › Protection."
        actions={
          <Button variant="primary" href="/settings/protection#waiting">
            See what’s waiting
          </Button>
        }
      />
    );
  }
  if (error) {
    return (
      <Banner
        tone="bad"
        title="Couldn’t load this paused deletion"
        action={
          <Button size="sm" type="button" icon="refresh" onClick={load}>
            Try again
          </Button>
        }
      >
        {error.message}
      </Banner>
    );
  }
  if (!item) return <PausedSkeleton label="Loading the paused deletion" />;
  return <PausedDeleteCard item={item} onChange={setItem} />;
}
