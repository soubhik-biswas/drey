import Link from "next/link";
import { AuthShell } from "@/components/auth/AuthShell";
import { buttonClass } from "@/components/ui";
import { PolicyBox } from "./PolicyBox";

export const metadata = { title: "Before you start" };

const linkClass = "font-medium text-link underline";

const STEPS: { title: string; amazon: string; body: React.ReactNode }[] = [
  {
    title: "A storage for your files",
    amazon: "bucket",
    body: (
      <>
        Open{" "}
        <a className={linkClass} href="https://console.aws.amazon.com/s3/buckets" target="_blank" rel="noreferrer">
          Amazon S3
        </a>{" "}
        and choose Create bucket. Pick the region closest to you and keep the name; Drey asks for it. A storage that already has files works too.
      </>
    ),
  },
  {
    title: "A user for Drey",
    amazon: "IAM user",
    body: (
      <>
        Open{" "}
        <a className={linkClass} href="https://console.aws.amazon.com/iam/home#/users" target="_blank" rel="noreferrer">
          Amazon IAM, under Users
        </a>
        , and choose Create user. Name it drey. It doesn&rsquo;t need access to the Amazon website.
      </>
    ),
  },
  {
    title: "Permissions for that user",
    amazon: "policy",
    body: <>On the user, choose Add permissions, then Create inline policy, then JSON, and paste the permissions below. They let Drey use this one storage and nothing else.</>,
  },
  {
    title: "A sign-in for that user",
    amazon: "access key",
    body: <>On the user, open Security credentials and choose Create access key. Copy the Access key ID and the Secret access key into Drey. Amazon shows the secret only once.</>,
  },
];

export default function BeforeYouStart() {
  return (
    <AuthShell width="wide">
      <h1 className="text-h1 tracking-[-0.02em] text-ink">Before you start</h1>
      <p className="mt-1.5 text-[15px] leading-[22px] text-muted">Drey keeps your files in Amazon storage that you own. You need four things from Amazon; the first time takes about ten minutes.</p>
      <ol className="mt-6 flex flex-col gap-5">
        {STEPS.map((s, n) => (
          <li key={s.title} className="flex gap-3">
            <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sunken text-small font-semibold text-ink tnum">
              {n + 1}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] leading-[22px] font-semibold text-ink">
                {s.title} <span className="font-normal text-muted">· Amazon calls it “{s.amazon}”</span>
              </h2>
              <p className="mt-0.5 text-body text-muted">{s.body}</p>
              {n === 2 && <PolicyBox />}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-8 border-t border-line pt-5">
        <Link href="/setup" className={buttonClass({ variant: "primary", size: "lg" })}>
          Back to setup
        </Link>
      </div>
    </AuthShell>
  );
}
