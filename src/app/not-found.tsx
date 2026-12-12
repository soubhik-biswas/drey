import { Button } from "@/components/ui";
import { StatePage } from "@/components/shell/StatePage";
import { currentUser } from "@/lib/server-session";

export default async function NotFound() {
  const signedIn = !!(await currentUser().catch(() => null));
  return (
    <StatePage
      chrome
      pose="searching"
      title="Nothing here"
      actions={
        signedIn ? (
          <Button href="/" variant="primary" size="lg">
            Go to your files
          </Button>
        ) : (
          <Button href="/signin" variant="primary" size="lg">
            Sign in
          </Button>
        )
      }
      note={signedIn ? <a href="/search">Search for it instead</a> : undefined}
    >
      This page or file may have moved, or the link has a typo.
    </StatePage>
  );
}
