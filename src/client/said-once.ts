import { useEffect, useState } from "react";

// For a live region whose words are also on screen: spoken when they change, then cleared so they are not read a second time.
export function useSaidOnce(text: string, ms = 4000): string {
  const [said, setSaid] = useState("");
  useEffect(() => {
    setSaid(text);
    if (!text) return;
    const t = setTimeout(() => setSaid(""), ms);
    return () => clearTimeout(t);
  }, [text, ms]);
  return said;
}
