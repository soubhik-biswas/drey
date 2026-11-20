import Link from "next/link";
import { Button } from "@/components/ui";
import { StatePage } from "@/components/shell/StatePage";

export default function NotFound() {
  return (
    <StatePage
      pose="searching"
      title="Nothing here"
      actions={
        <Button href="/" variant="primary" size="lg">
          Go to your files
        </Button>
      }
      note={<Link href="/search">Search for it instead</Link>}
    >
      This page or file may have moved, or the link has a typo.
    </StatePage>
  );
}
