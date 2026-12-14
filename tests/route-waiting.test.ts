import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountWaiting } from "@/components/account/AccountWaiting";
import { BackupPageWaiting } from "@/app/(app)/backup/BackupWaiting";
import { ShareTargetPageWaiting } from "@/app/(app)/share-target/ShareTargetWaiting";

const root = path.join(__dirname, "..", "src");
const app = (file: string) => fs.readFileSync(path.join(root, "app", "(app)", file), "utf8");
const draw = (c: () => React.ReactNode) => renderToStaticMarkup(createElement(c));
const count = (text: string, part: string) => text.split(part).length - 1;

describe("the screen shown while a page is on its way", () => {
  it("is the page's own shape for My account, Phone backup and Save to Drey", () => {
    expect(app("account/loading.tsx")).toContain("<AccountWaiting />");
    expect(app("backup/loading.tsx")).toContain("<BackupPageWaiting />");
    expect(app("share-target/loading.tsx")).toContain("<ShareTargetPageWaiting />");
  });

  it("keeps the same placeholder once the page itself is waiting for its data", () => {
    const account = app("account/page.tsx");
    expect(account).toContain("return <AccountWaiting />;");
    expect(account).not.toContain('aria-busy="true"');
    expect(app("backup/page.tsx")).toContain("{!ready && <BackupWaiting />}");
    expect(app("share-target/page.tsx")).toContain("{!read && <ShareTargetWaiting />}");
    for (const page of ["account/page.tsx", "backup/page.tsx", "share-target/page.tsx"]) expect(app(page), page).not.toContain("SkeletonRows");
  });

  it("speaks once for the whole page, however many cards are waiting", () => {
    for (const html of [draw(AccountWaiting), draw(BackupPageWaiting), draw(ShareTargetPageWaiting)]) expect(count(html, 'role="status"')).toBe(1);
  });

  it("draws My account as its two cards side by side and the cards under them", () => {
    const html = draw(AccountWaiting);
    expect(html).toContain("grid grid-cols-1 items-start gap-5 lg:grid-cols-2");
    expect(count(html, "rounded-lg border bg-surface")).toBe(4);
    expect(html).toContain("size-12 shrink-0 rounded-full");
  });

  it("shows a computer the code card and a phone the backup settings", () => {
    const html = draw(BackupPageWaiting);
    expect(html).toMatch(/pointer-coarse:hidden[^"]*"[^>]*>\s*<span[^>]*size-\[184px\]/);
    expect(html).toContain('<div class="pointer-fine:hidden">');
    expect(count(html, "h-[22px] w-9 shrink-0 rounded-full")).toBe(4);
  });
});
