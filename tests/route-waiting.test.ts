import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountWaiting } from "@/components/account/AccountWaiting";
import { BackupPageWaiting } from "@/app/(app)/backup/BackupWaiting";
import { ShareTargetPageWaiting } from "@/app/(app)/share-target/ShareTargetWaiting";
import { LinkWaiting } from "@/app/l/[token]/LinkWaiting";
import { RequestWaiting } from "@/app/r/[token]/RequestFrame";

const root = path.join(__dirname, "..", "src");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const app = (file: string) => read(path.join("app", "(app)", file));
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

describe("a shared link or file request while it opens", () => {
  it("uses one waiting frame for the first draw and for the wait that follows it", () => {
    expect(read("app/l/[token]/page.tsx")).toContain("fallback={<LinkWaiting />}");
    expect(read("app/l/[token]/LinkView.tsx")).toContain("return <LinkWaiting />;");
    expect(read("app/r/[token]/page.tsx")).toContain("fallback={<RequestWaiting />}");
    expect(read("app/r/[token]/RequestView.tsx")).toMatch(/<Page>\s*<RequestOpening \/>\s*<\/Page>/);
  });

  it("never waits on a blank page", () => {
    for (const file of ["app/l/[token]/page.tsx", "app/l/[token]/LinkView.tsx", "app/r/[token]/page.tsx", "app/r/[token]/RequestView.tsx"]) {
      expect(read(file), file).not.toContain('<main className="grid min-h-dvh place-items-center">');
    }
  });

  it("draws the link's bar and the request's card before either has loaded", () => {
    const link = draw(LinkWaiting);
    expect(link).toContain("sticky top-0 z-30 flex h-16 items-center border-b border-line bg-surface");
    expect(link).toContain("<svg");
    const request = draw(RequestWaiting);
    expect(request).toContain("paper-dots min-h-dvh");
    expect(request).toContain("rounded-lg border border-line bg-surface p-7 shadow-md");
    expect(count(request, 'role="status"')).toBe(1);
  });

  it("keeps the request's card in place when its content arrives", () => {
    const view = read("app/r/[token]/RequestView.tsx");
    expect(view).toContain('import { RequestFrame as Page, RequestOpening } from "./RequestFrame";');
    expect(view).not.toContain("function Page(");
  });
});
