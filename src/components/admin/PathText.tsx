import { Fragment } from "react";
import { cn } from "@/components/ui";

export function PathText({ path, className }: { path: string; className?: string }) {
  const parts = path.split("/");
  return (
    <span className={cn("font-mono [overflow-wrap:anywhere]", className)}>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <>
              /<wbr />
            </>
          )}
        </Fragment>
      ))}
    </span>
  );
}
