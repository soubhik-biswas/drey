import { errorText } from "@/client/api";
import { toast } from "@/components/ui";
import { signOut } from "./nav";

let leaving = false;

// Signing out is a round trip and then a page change, so the press is answered at once and a second one is ignored.
export function leave() {
  if (leaving) return;
  leaving = true;
  const id = toast.busy("Signing out");
  signOut().catch((e) => {
    leaving = false;
    toast.update(id, "Couldn’t sign out", { tone: "bad", description: errorText(e) });
  });
}
