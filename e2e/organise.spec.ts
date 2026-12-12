import { expect, test } from "@playwright/test";
import { SAMPLE_COPIES, SAMPLE_FILES, filesIn, foldersOf, moveFiles, openOrganise, readPlan, so, startSample, tree } from "./sample";

test("sorts the sample folder for real and reports what it did", async ({ page }) => {
  await openOrganise(page);
  const plan = await startSample(page);

  await expect(so(page, "s-files")).toHaveText(String(SAMPLE_FILES));
  await expect(so(page, "s-dups")).toHaveText(String(SAMPLE_COPIES));
  const before = await tree(page);
  expect(before).toHaveLength(SAMPLE_FILES);

  const cards = await so(page, "folders").locator("li").allTextContents();
  expect(cards).toHaveLength(plan.folders);
  expect(cards.every((c) => c.endsWith(", new folder"))).toBe(true);
  expect(cards.reduce((a, c) => a + Number(/: ([\d,]+) file/.exec(c)![1].replace(/,/g, "")), 0)).toBe(plan.files);
  await expect(so(page, "sub")).toContainText(`${SAMPLE_FILES - plan.files} files stay where they are`);

  await moveFiles(page);
  const big = await so(page, "p-big").locator("b").allTextContents();
  expect(big[0]).toBe(String(plan.files));
  expect(big[1]).toBe(String(plan.folders));
  expect(big[2]).toMatch(/^\d+\.\d s$/);

  const after = await tree(page);
  expect(foldersOf(after)).toHaveLength(plan.folders);
  expect(filesIn(after, true)).toHaveLength(plan.files);
  expect(filesIn(after, false)).toHaveLength(SAMPLE_FILES - plan.files);
  expect(filesIn(after, true).filter((p) => p.startsWith("Duplicates/"))).toHaveLength(SAMPLE_COPIES);
  await expect(so(page, "p-note")).toContainText(`The ${SAMPLE_COPIES} duplicates are in their own folder; nothing was deleted.`);
});

test("put everything back restores the exact starting folder", async ({ page }) => {
  await openOrganise(page);
  await startSample(page);
  const before = await tree(page);
  await moveFiles(page);
  expect(await tree(page)).not.toEqual(before);

  await page.keyboard.press("z");
  await expect(so(page, "undo-yes")).toBeFocused();
  await expect(so(page, "confirm-text")).toContainText("back where they were?");
  await so(page, "undo-yes").click();
  await expect(so(page, "p-title")).toHaveText("Everything is back where it was.");
  await expect(so(page, "p-text")).toContainText("empty folders removed.");
  expect(await tree(page)).toEqual(before);
});

test("a reload in the middle of the move puts the files back and offers to resume", async ({ page }) => {
  await page.addInitScript(() => {
    const proto = FileSystemFileHandle.prototype as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const step = typeof proto.move === "function" ? "move" : "createWritable";
    const real = proto[step];
    proto[step] = async function (this: unknown, ...a: unknown[]) {
      await new Promise((r) => setTimeout(r, 80));
      return real.apply(this, a);
    };
  });
  await openOrganise(page);
  const plan = await startSample(page);
  const before = await tree(page);

  await so(page, "go").click();
  await expect.poll(async () => Number(/^Moving ([\d,]+) of/.exec((await so(page, "p-title").textContent()) ?? "")?.[1] ?? 0), { timeout: 30_000 }).toBeGreaterThan(12);
  expect(await tree(page)).not.toEqual(before);
  await page.reload();

  await expect(so(page, "p-title")).toHaveText("This tab closed during the move", { timeout: 45_000 });
  await expect(so(page, "p-text")).toHaveText(/^We finished putting \d+ files back, so nothing is half-moved\.$/);
  expect(await tree(page)).toEqual(before);

  await page.getByRole("button", { name: "Resume" }).click();
  await expect(so(page, "p-title")).toHaveText("All tidy.", { timeout: 60_000 });
  const after = await tree(page);
  expect(filesIn(after, true)).toHaveLength(plan.files);
  expect(after).toHaveLength(SAMPLE_FILES + plan.folders);
});

test("nothing is requested from the network between choosing a folder and done", async ({ page, context }) => {
  await openOrganise(page);
  const requests: string[] = [];
  const note = (url: string) => /^(https?|wss?):/.test(url) && requests.push(url);
  context.on("request", (r) => note(r.url()));
  page.on("websocket", (ws) => note(ws.url()));

  await startSample(page);
  await moveFiles(page);
  expect(requests).toEqual([]);
});

test("reduced motion shows end states and still sorts", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const page = await context.newPage();
  await openOrganise(page);
  await expect(so(page, "root")).toHaveAttribute("data-rm", "true");
  const plan = await startSample(page);

  await expect(so(page, "play-label")).toHaveText("Play the sort");
  await so(page, "play").click();
  await expect(so(page, "play-label")).toHaveText("Replay");
  await expect(so(page, "root")).toHaveAttribute("data-state", "plan");
  await expect(so(page, "skip")).toHaveCount(0);
  expect(await so(page, "rule").first().evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");

  await moveFiles(page);
  expect(filesIn(await tree(page), true)).toHaveLength(plan.files);
  await context.close();
});

test("the keyboard plays the sort, reorders rules and adds a described rule", async ({ page }) => {
  await openOrganise(page);
  await startSample(page);

  await page.locator("body").click({ position: { x: 5, y: 400 } });
  await page.keyboard.press("Space");
  await expect(so(page, "root")).toHaveAttribute("data-state", "play");
  await so(page, "skip").click();
  await expect(so(page, "play-label")).toHaveText("Replay");
  await page.locator("body").click({ position: { x: 5, y: 400 } });
  await page.keyboard.press("r");
  await expect(so(page, "root")).toHaveAttribute("data-state", "play");
  await so(page, "skip").click();

  const kinds = () => page.locator(".so-rule-k").allTextContents();
  const first = (await kinds())[0];
  const grip = page.locator(".so-grip").first();
  await grip.focus();
  await page.keyboard.press("ArrowDown");
  expect((await kinds())[1]).toBe(first);
  await expect(page.locator(".so-grip").nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  expect((await kinds())[0]).toBe(first);

  await so(page, "describe").fill("frobnicate the wibbles");
  await page.keyboard.press("Enter");
  await expect(so(page, "hint")).toHaveText("Not sure what that means yet. Try: put screenshots in their own folder");
  const rules = await page.locator(".so-rule").count();
  await so(page, "describe").fill("put documents in a folder called Paperwork");
  await page.keyboard.press("Enter");
  await expect(page.locator(".so-rule")).toHaveCount(rules + 1);
  await expect(page.getByLabel("Folder for", { exact: false }).first()).toHaveValue("Paperwork");
  const plan = await readPlan(page);
  expect(plan.files).toBeGreaterThan(0);
});

test("without the folder picker, sample photos is the main button", async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });
  await openOrganise(page);
  await expect(so(page, "choose")).toHaveText("Folders need Chrome or Edge on a computer");
  await expect(so(page, "choose")).toHaveAttribute("aria-disabled", "true");
  await expect(so(page, "sample")).toHaveAttribute("data-primary", "true");
  await expect(so(page, "choose")).toHaveAttribute("data-primary", "false");
});

test("a chosen folder can still be put back after leaving and reloading", async ({ page }) => {
  // The system folder picker can't be driven by a test, so it hands back a real folder made in the browser's private file system.
  await page.addInitScript(() => {
    (window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker = async () => {
      const top = await navigator.storage.getDirectory();
      await top.removeEntry("Picked", { recursive: true }).catch(() => {});
      const dir = await top.getDirectoryHandle("Picked", { create: true });
      const files: [string, string][] = [["Report.pdf", "report"], ["Notes.docx", "notes on things"], ["Budget.xlsx", "1,2,3"], ["Trip.mov", "not really a video"], ["Scan.pdf", "same words"], ["Scan copy.pdf", "same words"], ["todo.xyz", "left alone"]];
      for (const [name, text] of files) {
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(text);
        await w.close();
      }
      return dir;
    };
  });
  const picked = () =>
    page.evaluate(async () => {
      type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
      const out: string[] = [];
      const walk = async (dir: Dir, path: string) => {
        for await (const [name, h] of dir.entries()) {
          out.push(`${path}${name}${h.kind === "directory" ? "/" : ""}`);
          if (h.kind === "directory") await walk(h as Dir, `${path}${name}/`);
        }
      };
      await walk((await (await navigator.storage.getDirectory()).getDirectoryHandle("Picked")) as Dir, "");
      return out.sort();
    });

  await openOrganise(page);
  await page.getByRole("button", { name: "Choose a folder" }).click();
  const plan = await readPlan(page);
  await expect(so(page, "folder-name")).toHaveText("Picked");
  await expect(so(page, "s-files")).toHaveText("7");
  await expect(so(page, "s-dups")).toHaveText("1");
  const before = await picked();
  await moveFiles(page);
  const after = await picked();
  expect(after.filter((p) => p.endsWith("/"))).toHaveLength(plan.folders);
  expect(after).toContain("todo.xyz");
  expect(after.some((p) => p.startsWith("Duplicates/Scan"))).toBe(true);

  await so(page, "top-start").click();
  await expect(so(page, "undo-earlier")).toBeVisible();
  await page.reload();
  await expect(page.getByText("“Picked” was tidied on")).toBeVisible();
  await so(page, "undo-earlier").click();
  await expect(so(page, "p-title")).toHaveText("Everything is back where it was.", { timeout: 30_000 });
  expect(await picked()).toEqual(before);
});
