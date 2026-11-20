import { spawn, spawnSync } from "node:child_process";

const cache = new Map<string, boolean>();

export function hasTool(cmd: string): boolean {
  if (!cache.has(cmd)) {
    const r = spawnSync(cmd, ["-version"], { stdio: "ignore", timeout: 5000 });
    cache.set(cmd, !r.error);
  }
  return cache.get(cmd)!;
}

export function run(cmd: string, args: string[], opts: { timeoutMs?: number; maxBytes?: number } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let bytes = 0;
    const max = opts.maxBytes ?? 32 * 1024 ** 2;
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs ?? 30_000);
    child.stdout.on("data", (c: Buffer) => {
      bytes += c.length;
      if (bytes > max) child.kill("SIGKILL");
      else chunks.push(c);
    });
    child.on("error", (e) => (clearTimeout(timer), reject(e)));
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`${cmd} exited with ${code}`));
    });
  });
}
