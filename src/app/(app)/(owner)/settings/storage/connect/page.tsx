"use client";

import { useState } from "react";
import { BucketChecks, BucketConnectForm, IndexProgress } from "@/components/BucketSetup";
import { folderHref } from "@/client/format";
import { Breadcrumbs, Button, Card, PageHeader } from "@/components/ui";
import { SettingsFrame } from "../../SettingsNav";

const STEP_LABEL = { connect: "Step 1 of 3 · Details", checks: "Step 2 of 3 · Checks", index: "Step 3 of 3 · Your files" } as const;

export default function ConnectBucketPage() {
  const [bucket, setBucket] = useState<{ id: number; name: string } | null>(null);
  const [step, setStep] = useState<"connect" | "checks" | "index">("connect");
  return (
    <SettingsFrame>
    <div className="mx-auto w-full max-w-[720px]">
      <PageHeader
        breadcrumbs={<Breadcrumbs items={[{ label: "Storage", href: "/settings/storage" }, { label: "Connect storage" }]} />}
        title="Connect storage"
        description="Add another Amazon S3 storage to this Drey. Drey reads what's there and never moves anything."
      />
      <p className="mb-3 text-label tracking-[0.06em] text-muted uppercase">{STEP_LABEL[step]}</p>
      <Card padding="lg" className="motion-safe:animate-rise-in" key={step}>
        {step === "connect" && (
          <BucketConnectForm
            onConnected={(b) => {
              setBucket(b);
              setStep("checks");
            }}
          />
        )}
        {step === "checks" && bucket && <BucketChecks bucketId={bucket.id} bucketName={bucket.name} onReady={() => setStep("index")} />}
        {step === "index" && bucket && (
          <div>
            <h2 className="mb-4 text-h3 text-ink">Your files in {bucket.name}</h2>
            <IndexProgress
              bucketId={bucket.id}
              start
              actions={
                <Button variant="primary" iconEnd="chev-r" external href={folderHref(bucket.name, "")}>
                  Open {bucket.name}
                </Button>
              }
            />
          </div>
        )}
      </Card>
    </div>
    </SettingsFrame>
  );
}
