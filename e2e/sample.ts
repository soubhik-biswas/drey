import { expect, type Page } from "@playwright/test";

export const SAMPLE_FILES = 206;
export const SAMPLE_COPIES = 8;

export const so = (page: Page, name: string) => page.locator(`[data-so="${name}"]`);

export async function openOrganise(page: Page) {
  await page.goto("/organise");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("#so-h1")).toBeVisible();
}

// Every file and folder in the sample folder, with sizes, as the browser's private file system holds it.
export function tree(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    type Dir = FileSystemDirectoryHandle & { entries(): AsyncIterable<[string, FileSystemHandle]> };
    const home = await (await navigator.storage.getDirectory()).getDirectoryHandle("drey-smart-organise");
    const out: string[] = [];
    const walk = async (dir: Dir, path: string) => {
      for await (const [name, h] of dir.entries()) {
        if (h.kind === "directory") {
          out.push(`${path}${name}/`);
          await walk(h as Dir, `${path}${name}/`);
        } else out.push(`${path}${name} ${(await (h as FileSystemFileHandle).getFile()).size}`);
      }
    };
    await walk((await home.getDirectoryHandle("Sample photos")) as Dir, "");
    return out.sort();
  });
}

export type Planned = { files: number; folders: number };

export async function readPlan(page: Page): Promise<Planned> {
  await expect(so(page, "go")).toHaveText("Move files", { timeout: 45_000 });
  const m = /^Move ([\d,]+) files into (\d+) folders/.exec((await so(page, "sum").textContent()) ?? "");
  expect(m).not.toBeNull();
  return { files: Number(m![1].replace(/,/g, "")), folders: Number(m![2]) };
}

export async function startSample(page: Page): Promise<Planned> {
  await page.getByRole("button", { name: "Try with sample photos" }).click();
  return readPlan(page);
}

export async function moveFiles(page: Page) {
  await so(page, "go").click();
  await expect(so(page, "p-title")).toHaveText("All tidy.", { timeout: 45_000 });
}

export const filesIn = (list: string[], inFolders: boolean) => list.filter((p) => !p.endsWith("/") && p.includes("/") === inFolders);
export const foldersOf = (list: string[]) => list.filter((p) => p.endsWith("/"));
