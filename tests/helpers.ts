import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closeDb, getDb } from "@/lib/db";
import { setS3Factory } from "@/lib/s3";
import { handle } from "@/server";
import { FakeS3 } from "./fake-s3";

export function freshEnv() {
  closeDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drey-test-"));
  process.env.DREY_DATA_DIR = dir;
  process.env.DREY_PUBLIC_URL = "http://drey.test";
  delete process.env.DREY_DB_FILE;
  delete process.env.SMTP_URL;
  getDb();
  const fake = new FakeS3();
  setS3Factory(() => fake.port());
  return { dir, fake };
}

export class Client {
  cookies = new Map<string, string>();
  constructor(public headers: Record<string, string> = {}) {}

  async call(method: string, path: string, body?: unknown) {
    const url = new URL("http://drey.test/api/v1" + path);
    const req = new Request(url, {
      method,
      headers: {
        "content-type": "application/json",
        origin: "http://drey.test",
        cookie: [...this.cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; "),
        ...this.headers,
      },
      body: body === undefined || method === "GET" ? undefined : JSON.stringify(body),
    });
    const res = await handle(req, url.pathname.replace("/api/v1/", "").split("/").filter(Boolean));
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const [k, v] = pair.split("=");
      if (/Max-Age=0/.test(c)) this.cookies.delete(k);
      else this.cookies.set(k, decodeURIComponent(v));
    }
    const text = await res.text();
    const data = text && (res.headers.get("content-type") ?? "").includes("json") ? JSON.parse(text) : text;
    return { status: res.status, data, headers: res.headers };
  }

  get = (p: string) => this.call("GET", p);
  post = (p: string, b: unknown = {}) => this.call("POST", p, b);
  patch = (p: string, b: unknown = {}) => this.call("PATCH", p, b);
  del = (p: string, b: unknown = {}) => this.call("DELETE", p, b);
}

export async function setupOwner(fake: FakeS3, opts: { versioning?: boolean } = {}) {
  fake.addBucket("family-drive", { versioning: opts.versioning ?? true });
  const owner = new Client();
  const r = await owner.post("/setup/owner", { name: "Ritika Sen", email: "ritika@example.com", password: "correct-horse-staple", dreyName: "Sen Home" });
  if (r.status !== 200) throw new Error(JSON.stringify(r.data));
  const b = await owner.post("/buckets", { name: "family-drive", region: "ap-south-1", auth: "key", accessKeyId: "AKIATEST", secretAccessKey: "secret" });
  if (b.status !== 200) throw new Error(JSON.stringify(b.data));
  return { owner, bucketId: b.data.bucket.id as number };
}

export async function scan(owner: Client, bucketId: number) {
  const { startScan } = await import("@/lib/indexer");
  await startScan(bucketId);
}
