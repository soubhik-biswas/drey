"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { formatWhen } from "@/client/format";

const SHEET_ID = "drey-print-codes";
const PRINT_ONLY = `@media print { body > *:not(#${SHEET_ID}) { display: none !important; } #${SHEET_ID} { display: block !important; } @page { margin: 18mm; } }`;

export function PrintCodes({ codes, email, dreyName, onDone }: { codes: string[]; email: string; dreyName: string; onDone: () => void }) {
  useEffect(() => {
    window.addEventListener("afterprint", onDone);
    const frame = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", onDone);
    };
  }, [onDone]);

  return createPortal(
    <div id={SHEET_ID} className="hidden font-sans" style={{ color: "#000", background: "#fff" }}>
      <style>{PRINT_ONLY}</style>
      <h1 style={{ font: "600 22pt/1.2 Inter, sans-serif", margin: 0 }}>{dreyName} recovery codes</h1>
      <p style={{ margin: "6pt 0 0", fontSize: "11pt" }}>
        For {email} · Made {formatWhen(Date.now(), { relative: false })}
      </p>
      <p style={{ margin: "16pt 0 0", fontSize: "11pt", lineHeight: 1.5 }}>
        If you lose your phone, type one of these in place of the code from your authenticator app. Each code works once. Making new codes cancels
        these.
      </p>
      <ol
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "12pt 32pt",
          margin: "20pt 0 0",
          padding: "16pt",
          border: "1pt solid #000",
          borderRadius: "6pt",
          listStyle: "none",
          font: "600 16pt/1.2 ui-monospace, Menlo, monospace",
          letterSpacing: "0.06em",
        }}
      >
        {codes.map((c) => (
          <li key={c}>
            <span style={{ display: "inline-block", width: "14pt", height: "14pt", border: "1pt solid #000", marginRight: "10pt", verticalAlign: "-2pt" }} />
            {c}
          </li>
        ))}
      </ol>
      <p style={{ margin: "16pt 0 0", fontSize: "10pt" }}>Tick a box when you use a code. Keep this page somewhere safe and private.</p>
    </div>,
    document.body,
  );
}
