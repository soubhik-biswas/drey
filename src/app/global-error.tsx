"use client";

import "./globals.css";
import { themeBootScript } from "@/client/theme";
import { ErrorView } from "@/components/shell/ErrorView";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <title>Something went wrong · Drey</title>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <ErrorView chrome error={error} reset={reset} />
      </body>
    </html>
  );
}
