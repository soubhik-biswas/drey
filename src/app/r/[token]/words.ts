import { plural } from "@/client/format";

export function sendLabel(picked: number, ready: number): string {
  if (!picked) return "Choose files first";
  if (!ready) return "Nothing here can be sent";
  return `Send ${plural(ready, "file")}`;
}
