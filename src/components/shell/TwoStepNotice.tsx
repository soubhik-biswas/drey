import type { User } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { statusFor } from "@/lib/two-step";
import { formatWhen } from "@/client/format";
import { Banner, Button } from "@/components/ui";

export function TwoStepNotice({ user }: { user: User }) {
  const s = statusFor(user);
  if (!s.required || s.enabled || s.passkeySession) return null;
  const when = s.deadline ? formatWhen(s.deadline, { style: "sentence", timeZone: getSettings().timeZone }) : "";
  return (
    <Banner
      tone={s.blocked ? "bad" : "warn"}
      icon="shield-check"
      className="mb-5"
      title={s.blocked ? "Turn on two-step sign-in to keep using Drey" : "Turn on two-step sign-in"}
      action={
        <Button size="sm" href="/account#two-step">
          Set it up
        </Button>
      }
    >
      {s.blocked
        ? "Your files and shares are paused until you add a code from an authenticator app."
        : user.role === "owner"
          ? `Your two-step policy covers you. Set it up by ${when}.`
          : `The owner asks you to add a code from an authenticator app when you sign in. Set it up by ${when}.`}
    </Banner>
  );
}
