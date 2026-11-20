"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/client/api";
import { BucketChecks, BucketConnectForm, IndexProgress } from "@/components/BucketSetup";

const STEPS = ["Owner account", "Connect bucket", "Check bucket", "First index"];

export function SetupWizard({ hasOwner, bucket: initialBucket }: { hasOwner: boolean; bucket: { id: number; name: string } | null }) {
  const router = useRouter();
  const [step, setStep] = useState(hasOwner ? (initialBucket ? 2 : 1) : 0);
  const [bucket, setBucket] = useState(initialBucket);
  const [form, setForm] = useState({ name: "", email: "", password: "", dreyName: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function createOwner(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/setup/owner", { body: form });
      setStep(1);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    await api("/setup/done", { body: {} });
    router.push("/library");
    router.refresh();
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: 16 }}>
      <h1>Drey setup</h1>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} style={{ fontWeight: i === step ? 700 : 400 }}>
            {i < step ? "✓ " : ""}
            {s}
          </li>
        ))}
      </ol>
      <p className="muted">Step {step + 1} of 4</p>

      {step === 0 && (
        <form onSubmit={createOwner} className="stack">
          <h2>Create the owner account</h2>
          <p>The owner connects buckets, invites guests and can see everything. There is one owner per Drey. Only the first person to open this address can finish setup.</p>
          <label className="field">
            Your name
            <input required value={form.name} onChange={set("name")} autoComplete="name" />
          </label>
          <label className="field">
            Email
            <input required type="email" value={form.email} onChange={set("email")} autoComplete="email" />
          </label>
          <label className="field">
            Password
            <input required type="password" minLength={12} value={form.password} onChange={set("password")} autoComplete="new-password" />
            <span className="muted">At least 12 characters. You can add a passkey after setup.</span>
          </label>
          <label className="field">
            Name this Drey
            <input value={form.dreyName} onChange={set("dreyName")} placeholder="Sen Home" />
            <span className="muted">Guests see this name in invites and on shared links.</span>
          </label>
          {error && <p className="error">{error}</p>}
          <div>
            <button type="submit" disabled={busy}>
              Continue
            </button>
          </div>
        </form>
      )}

      {step === 1 && (
        <section className="stack">
          <h2>Connect your S3 bucket</h2>
          <p>Use a bucket that's empty or already full of files. Drey reads what's there and never moves anything. Drey supports Amazon S3 only for now.</p>
          <BucketConnectForm
            onConnected={(b) => {
              setBucket(b);
              setStep(2);
            }}
          />
        </section>
      )}

      {step === 2 && bucket && (
        <section>
          <p className="muted">Files go straight between your browser and the bucket, so the bucket has to accept requests from this address.</p>
          <BucketChecks bucketId={bucket.id} bucketName={bucket.name} onReady={() => setStep(3)} />
        </section>
      )}

      {step === 3 && bucket && (
        <section className="stack">
          <h2>Reading your bucket</h2>
          <p>You can open the library now. Folders fill in as they're read. The index is a copy of the bucket's listing; nothing in the bucket changes while it builds.</p>
          <IndexProgress bucketId={bucket.id} start />
          <div>
            <button type="button" onClick={finish}>
              Open the library
            </button>
          </div>
        </section>
      )}
    </main>
  );
}
