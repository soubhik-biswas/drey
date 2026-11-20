"use client";

import { useState } from "react";
import { BucketChecks, BucketConnectForm, IndexProgress } from "@/components/BucketSetup";
import { folderHref } from "@/client/format";

export default function ConnectBucketPage() {
  const [bucket, setBucket] = useState<{ id: number; name: string } | null>(null);
  const [step, setStep] = useState<"connect" | "checks" | "index">("connect");
  return (
    <>
      <h1>Connect a bucket</h1>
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
        <div className="stack">
          <IndexProgress bucketId={bucket.id} start />
          <a href={folderHref(bucket.name, "")}>Open {bucket.name}</a>
        </div>
      )}
    </>
  );
}
