import { Button } from "@/components/ui";
import { StatePage } from "@/components/shell/StatePage";

export default function NotFound() {
  return (
    <StatePage
      chrome
      pose="searching"
      title="Nothing here"
      actions={
        <Button href="/" variant="primary" size="lg">
          Go to your files
        </Button>
      }
      note={<a href="/search">Search for it instead</a>}
    >
      This page or file may have moved, or the link has a typo.
    </StatePage>
  );
}
