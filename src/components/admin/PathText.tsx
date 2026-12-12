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

// Cuts a long path at its start, so the folder that tells two results apart stays in view.
export function PathTail({ path, className }: { path: string; className?: string }) {
  return (
    <span className={cn("block ellipsis [direction:rtl]", className)} title={path}>
      <bdi>{path}</bdi>
    </span>
  );
}
