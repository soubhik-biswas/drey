import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ on: false, fail: false, outbox: [] as { to: string; subject: string; text: string }[] }));
const passkey = vi.hoisted(() => ({ userId: 0 }));

vi.mock("@/lib/mail", () => ({
  mailEnabled: () => mail.on,
  sendMail: async (to: string, subject: string, text: string) => {
    if (!mail.on || mail.fail) return false;
    mail.outbox.push({ to, subject, text });
    return true;
  },
  testMail: async () => null,
}));

vi.mock("@/lib/passkeys", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/passkeys")>();
  return {
    ...real,
    verifyAuthentication: async () => {
      const { getUser } = await import("@/lib/auth");
      const user = getUser(passkey.userId);
      if (!user) throw new Error("No passkey user");
      return user;
    },
  };
});

import { Client, freshEnv } from "./helpers";
import type { FakeS3 } from "./fake-s3";
import { createGuest, type User } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { clearEmailLinkLimits } from "@/lib/email-link";
import { STEP_MS, totpCode } from "@/lib/two-step";
import { sendTwoStepReminders } from "@/lib/two-step-reminders";
import { encodeQr, formatBits, penalty, pickVersion, qrPath, qrSvg, reedSolomon, versionBits, type QrMatrix } from "@/client/qr";

const DAY = 86400_000;
const OWNER = { email: "ritika@example.com", password: "correct-horse-staple" };
const GUEST = { email: "dev@example.com", password: "guest-password-123" };

let fake: FakeS3;
beforeEach(() => {
  ({ fake } = freshEnv());
  mail.on = false;
  mail.fail = false;
  mail.outbox = [];
  passkey.userId = 0;
  clearEmailLinkLimits();
});
afterEach(() => {
  vi.useRealTimers();
});

const EXP = new Array<number>(512);
const LOG = new Array<number>(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
    x &= 0xff;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
}
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// The ISO 18004 format strings for level M, masks 0 to 7.
const M_FORMATS = ["101010000010010", "101000100100101", "101111001111100", "101101101001011", "100010111111001", "100000011001110", "100111110010111", "100101010100000"].map((b) =>
  parseInt(b, 2),
);
// The eight mask conditions from ISO 18004 table 10, written out separately from the encoder; i is the row, j the column.
const ISO_MASKS: ((i: number, j: number) => boolean)[] = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (_, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0,
];
const VERSION_INFO: Record<number, number> = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };
const M_BLOCKS: Record<number, { ec: number; groups: [number, number][] }> = {
  1: { ec: 10, groups: [[1, 16]] },
  2: { ec: 16, groups: [[1, 28]] },
  3: { ec: 26, groups: [[1, 44]] },
  4: { ec: 18, groups: [[2, 32]] },
  5: { ec: 24, groups: [[2, 43]] },
  6: { ec: 16, groups: [[4, 27]] },
  7: { ec: 18, groups: [[4, 31]] },
  8: { ec: 22, groups: [[2, 38], [2, 39]] },
  9: { ec: 22, groups: [[3, 36], [2, 37]] },
  10: { ec: 26, groups: [[4, 43], [1, 44]] },
};
const ALIGN_CENTRES: Record<number, number[]> = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

function reservedMap(version: number, n: number): boolean[][] {
  const res = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  const rect = (r0: number, r1: number, c0: number, c1: number) => {
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) res[r][c] = true;
  };
  rect(0, 8, 0, 8);
  rect(0, 8, n - 8, n - 1);
  rect(n - 8, n - 1, 0, 8);
  const finderOnly = res.map((row) => row.slice());
  for (let i = 0; i < n; i++) res[6][i] = res[i][6] = true;
  for (const r of ALIGN_CENTRES[version]) {
    for (const c of ALIGN_CENTRES[version]) {
      let clash = false;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) clash ||= finderOnly[r + dr][c + dc];
      if (!clash) rect(r - 2, r + 2, c - 2, c + 2);
    }
  }
  if (version >= 7) {
    rect(0, 5, n - 11, n - 9);
    rect(n - 11, n - 9, 0, 5);
  }
  return res;
}

function readQr(m: QrMatrix): { text: string; mask: number; version: number } {
  const n = m.length;
  const version = (n - 17) / 4;
  expect(Number.isInteger(version)).toBe(true);
  for (const [top, left] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const edge = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        expect(m[top + r][left + c]).toBe(edge || core);
      }
    }
  }
  for (let i = 8; i < n - 8; i++) {
    expect(m[6][i]).toBe(i % 2 === 0);
    expect(m[i][6]).toBe(i % 2 === 0);
  }
  expect(m[n - 8][8]).toBe(true);

  let a = 0;
  let b = 0;
  const firstCopy: [number, number][] = [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]];
  firstCopy.forEach(([r, c], i) => (a |= (m[r][c] ? 1 : 0) << i));
  for (let i = 0; i < 8; i++) b |= (m[8][n - 1 - i] ? 1 : 0) << i;
  for (let i = 8; i < 15; i++) b |= (m[n - 15 + i][8] ? 1 : 0) << i;
  expect(a).toBe(b);
  const mask = M_FORMATS.indexOf(a);
  expect(mask).toBeGreaterThanOrEqual(0);

  if (version >= 7) {
    let v1 = 0;
    let v2 = 0;
    for (let i = 0; i < 18; i++) {
      v1 |= (m[Math.floor(i / 3)][n - 11 + (i % 3)] ? 1 : 0) << i;
      v2 |= (m[n - 11 + (i % 3)][Math.floor(i / 3)] ? 1 : 0) << i;
    }
    expect(v1).toBe(VERSION_INFO[version]);
    expect(v2).toBe(VERSION_INFO[version]);
  }

  const flip = ISO_MASKS[mask];
  const res = reservedMap(version, n);
  const bits: number[] = [];
  let up = true;
  for (let x = n - 1; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let t = 0; t < n; t++) {
      const y = up ? n - 1 - t : t;
      for (const c of [x, x - 1]) if (!res[y][c]) bits.push(m[y][c] !== flip(y, c) ? 1 : 0);
    }
    up = !up;
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(bits.slice(i, i + 8).reduce((acc, bit) => acc * 2 + bit, 0));

  const { ec, groups } = M_BLOCKS[version];
  const lengths = groups.flatMap(([count, len]) => new Array<number>(count).fill(len));
  const blocks = lengths.map(() => [] as number[]);
  let at = 0;
  for (let i = 0; i < Math.max(...lengths); i++) lengths.forEach((len, k) => i < len && blocks[k].push(bytes[at++]));
  for (let i = 0; i < ec; i++) blocks.forEach((blk) => blk.push(bytes[at++]));
  for (const blk of blocks) {
    for (let j = 0; j < ec; j++) {
      let s = 0;
      for (const c of blk) s = mul(s, EXP[j]) ^ c;
      expect(s).toBe(0);
    }
  }

  const data = blocks.flatMap((blk, k) => blk.slice(0, lengths[k]));
  const stream = data.flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (byte >> i) & 1));
  let p = 0;
  const take = (len: number) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = v * 2 + stream[p++];
    return v;
  };
  expect(take(4)).toBe(0b0100);
  const count = take(version < 10 ? 8 : 16);
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i++) out[i] = take(8);
  return { text: new TextDecoder().decode(out), mask, version };
}

describe("QR codes", () => {
  it("matches the published Reed-Solomon example for version 1-M", () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(reedSolomon(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it("makes the standard format and version strings", () => {
    for (let mask = 0; mask < 8; mask++) expect(formatBits(mask)).toBe(M_FORMATS[mask]);
    for (const v of [7, 8, 9, 10]) expect(versionBits(v)).toBe(VERSION_INFO[v]);
  });

  it("picks the smallest version that fits", () => {
    expect(pickVersion(14)).toBe(1);
    expect(pickVersion(15)).toBe(2);
    expect(pickVersion(26)).toBe(2);
    expect(pickVersion(27)).toBe(3);
    expect(pickVersion(213)).toBe(10);
    expect(pickVersion(214)).toBeNull();
  });

  it("reads back every version from 1 to 10", () => {
    const sizes = [1, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213];
    for (const len of sizes) {
      const text = Array.from({ length: len }, (_, i) => "abcdefghijklmnopqrstuvwxyz0123456789:/?=&"[(i * 7 + len) % 41]).join("");
      const qr = encodeQr(text);
      const back = readQr(qr.matrix);
      expect(back.text).toBe(text);
      expect(back.version).toBe(qr.version);
      expect(back.version).toBe(pickVersion(len));
      expect(back.mask).toBe(qr.mask);
    }
  });

  it("reads back with every mask, and chooses the lowest penalty", () => {
    const text = "otpauth://totp/Sen%20Home:ritika%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Sen%20Home";
    const scores: number[] = [];
    for (let mask = 0; mask < 8; mask++) {
      const qr = encodeQr(text, { mask });
      const back = readQr(qr.matrix);
      expect(back.text).toBe(text);
      expect(back.mask).toBe(mask);
      scores.push(penalty(qr.matrix));
    }
    const chosen = encodeQr(text);
    expect(penalty(chosen.matrix)).toBe(Math.min(...scores));
  });

  it("scores the four penalty rules, counting the quiet zone as light", () => {
    const blank = Array.from({ length: 11 }, () => new Array<boolean>(11).fill(false));
    expect(penalty(blank)).toBe(22 * 9 + 100 * 3 + 100);
    const finderRow = blank.map((row) => row.slice());
    [1, 0, 1, 1, 1, 0, 1].forEach((b, k) => (finderRow[0][2 + k] = b === 1));
    expect(penalty(finderRow)).toBe(80 + 184 + 276 + 90);
  });

  it("has a reader that notices a damaged code", () => {
    const { matrix } = encodeQr("otpauth://totp/x?secret=ABC");
    const n = matrix.length;
    const damaged = matrix.map((row) => row.slice());
    damaged[n - 1][n - 1] = !damaged[n - 1][n - 1];
    expect(() => readQr(damaged)).toThrow();
  });

  it("keeps non-ASCII text intact", () => {
    const text = "otpauth://totp/Café%20Ünï:anaïs@exämple.com?secret=ABC";
    expect(readQr(encodeQr(text).matrix).text).toBe(text);
    expect(readQr(encodeQr("Ananya’s drive ☂︎").matrix).text).toBe("Ananya’s drive ☂︎");
  });

  it("draws one square per dark module and refuses text that's too long", () => {
    const { matrix } = encodeQr("hello");
    const dark = matrix.flat().filter(Boolean).length;
    const area = [...qrPath(matrix).matchAll(/h(\d+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
    expect(area).toBe(dark);
    const svg = qrSvg("hello");
    expect(svg?.size).toBe(matrix.length + 8);
    expect(qrSvg("x".repeat(214))).toBeNull();
    expect(() => encodeQr("x".repeat(214))).toThrow(RangeError);
  });

  it("encodes the real setup address from two-step setup", async () => {
    const { owner } = await setup();
    const r = await owner.post("/me/two-step/setup");
    expect(readQr(encodeQr(r.data.uri).matrix).text).toBe(r.data.uri);
  });
});

async function setup() {
  fake.addBucket("family-drive", { versioning: true });
  const owner = new Client();
  const r = await owner.post("/setup/owner", { name: "Ritika Sen", ...OWNER, dreyName: "Sen Home" });
  expect(r.status).toBe(200);
  return { owner };
}

async function enrol(c: Client) {
  const s = await c.post("/me/two-step/setup");
  const secret = s.data.secret as string;
  expect((await c.post("/me/two-step/confirm", { code: totpCode(secret) })).status).toBe(200);
  return secret;
}

async function signIn(creds: { email: string; password: string }) {
  const c = new Client();
  const r = await c.post("/auth/signin", creds);
  expect(r.status).toBe(200);
  return { c, r };
}

async function passkeySignIn(user: User) {
  passkey.userId = user.id;
  const c = new Client();
  const r = await c.post("/auth/passkey/login", { challengeId: "x", response: {} });
  expect(r.status).toBe(200);
  return c;
}

const methods = () => (getDb().prepare("select method from sessions order by created_at, rowid").all() as { method: string | null }[]).map((r) => r.method);

async function policyWithGuest(policy = "everyone", graceDays = 7) {
  const { owner } = await setup();
  await enrol(owner);
  const guest = createGuest({ email: GUEST.email, name: "Dev Sen", password: GUEST.password });
  const p = await owner.patch("/settings/two-step", { policy, graceDays });
  expect(p.status).toBe(200);
  return { owner, guest };
}

describe("how each session signed in", () => {
  it("records password, code, email link and passkey sign-ins", async () => {
    const { owner } = await setup();
    expect(methods()).toEqual(["password"]);
    const secret = await enrol(owner);

    const { c, r } = await signIn(OWNER);
    const ticket = r.data.twoStep.ticket;
    expect((await c.post("/auth/two-step", { ticket, code: totpCode(secret, Date.now() + STEP_MS) })).status).toBe(200);
    const listed = (await c.get("/me/sessions")).data.sessions;
    expect(listed.find((s: { current: boolean }) => s.current).method).toBe("password+code");

    mail.on = true;
    const guest = createGuest({ email: GUEST.email, name: "Dev Sen", password: GUEST.password });
    const visitor = new Client();
    expect((await visitor.post("/auth/email-link", { email: GUEST.email })).status).toBe(200);
    const token = /\/signin\/link\/([A-Za-z0-9_-]+)/.exec(mail.outbox[0].text)?.[1];
    expect((await visitor.post("/auth/email-link/redeem", { token })).status).toBe(200);
    expect((await visitor.get("/me/sessions")).data.sessions[0].method).toBe("email");

    await passkeySignIn(guest);
    expect(methods()).toEqual(["password", "password+code", "email", "passkey"]);
  });

  it("records an email link followed by a code", async () => {
    mail.on = true;
    await setup();
    const guest = createGuest({ email: GUEST.email, name: "Dev Sen", password: GUEST.password });
    const g = (await signIn(GUEST)).c;
    const secret = await enrol(g);
    const visitor = new Client();
    await visitor.post("/auth/email-link", { email: guest.email });
    const token = /\/signin\/link\/([A-Za-z0-9_-]+)/.exec(mail.outbox.at(-1)!.text)?.[1];
    const step = await visitor.post("/auth/email-link/redeem", { token });
    expect(step.data.twoStep.ticket).toBeTruthy();
    expect((await visitor.post("/auth/two-step", { ticket: step.data.twoStep.ticket, code: totpCode(secret, Date.now() + STEP_MS) })).status).toBe(200);
    expect((await visitor.get("/me/sessions")).data.sessions.find((s: { current: boolean }) => s.current).method).toBe("email+code");
    const log = getDb().prepare("select detail from activity where action = 'auth.signin' order by id desc limit 1").get() as { detail: string };
    expect(log.detail).toContain("email link and code");
  });

  it("keeps the sign-in method when the password changes", async () => {
    await setup();
    const guest = createGuest({ email: GUEST.email, name: "Dev Sen", password: GUEST.password });
    const c = await passkeySignIn(guest);
    expect((await c.patch("/me", { currentPassword: GUEST.password, newPassword: "a-brand-new-password" })).status).toBe(200);
    expect((await c.get("/me/sessions")).data.sessions.map((s: { method: string }) => s.method)).toEqual(["passkey"]);
  });
});

describe("a passkey counts as two-step", () => {
  it("lets a passkey sign-in through once the grace period ends", async () => {
    const { guest } = await policyWithGuest("everyone", 0);
    const pw = (await signIn(GUEST)).c;
    const blocked = await pw.get("/shared-with-me");
    expect(blocked.status).toBe(403);
    expect(blocked.data.error.code).toBe("two_step_required");
    expect((await pw.get("/me/two-step")).data).toMatchObject({ blocked: true, passkeySession: false });

    const pk = await passkeySignIn(guest);
    expect((await pk.get("/shared-with-me")).status).toBe(200);
    expect((await pk.get("/me/two-step")).data).toMatchObject({ required: true, enabled: false, blocked: false, passkeySession: true });
  });

  it("shows the owner who has a passkey", async () => {
    const { owner, guest } = await policyWithGuest();
    getDb().prepare("insert into passkeys (id, user_id, public_key, created_at) values (?, ?, ?, ?)").run("pk-1", guest.id, Buffer.from([1]), Date.now());
    const person = (await owner.get("/settings/two-step")).data.people.find((p: { id: number }) => p.id === guest.id);
    expect(person).toMatchObject({ passkey: true, enabled: false, required: true, exempt: false });
  });
});

describe("exempting one person", () => {
  it("leaves them out until the owner includes them again", async () => {
    const { owner, guest } = await policyWithGuest("everyone", 0);
    const g = (await signIn(GUEST)).c;
    expect((await g.get("/shared-with-me")).status).toBe(403);

    const r = await owner.post("/settings/two-step/exempt", { userId: guest.id });
    expect(r.status).toBe(200);
    expect(r.data.exempt).toEqual([expect.objectContaining({ id: guest.id, name: "Dev Sen", email: GUEST.email })]);
    expect(r.data.people.find((p: { id: number }) => p.id === guest.id)).toMatchObject({ exempt: true, required: false });
    expect((await g.get("/shared-with-me")).status).toBe(200);
    expect((await g.get("/me/two-step")).data).toMatchObject({ required: false, exempt: true, blocked: false });

    expect((await owner.patch("/settings/two-step", { policy: "editors" })).status).toBe(200);
    expect((await owner.patch("/settings/two-step", { policy: "everyone" })).status).toBe(200);
    expect((await g.get("/shared-with-me")).status).toBe(200);

    expect((await owner.post("/settings/two-step/exempt", { userId: guest.id })).data.exempt).toHaveLength(1);
    const logged = () => (getDb().prepare("select action from activity where action like 'two-step.exempt%' order by id").all() as { action: string }[]).map((r) => r.action);
    expect(logged()).toEqual(["two-step.exempt"]);

    const back = await owner.del(`/settings/two-step/exempt/${guest.id}`);
    expect(back.status).toBe(200);
    expect(back.data.exempt).toEqual([]);
    expect((await g.get("/shared-with-me")).status).toBe(403);
    expect((await owner.del(`/settings/two-step/exempt/${guest.id}`)).status).toBe(200);
    expect(logged()).toEqual(["two-step.exempt", "two-step.exempt-end"]);
  });

  it("gives the usual time to set it up when someone is included again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-01T10:00:00Z"));
    const { owner, guest } = await policyWithGuest("everyone", 7);
    await owner.post("/settings/two-step/exempt", { userId: guest.id });
    vi.setSystemTime(new Date("2026-11-21T10:00:00Z"));
    const g = (await signIn(GUEST)).c;
    expect((await g.get("/shared-with-me")).status).toBe(200);

    const back = await owner.del(`/settings/two-step/exempt/${guest.id}`);
    expect(back.data.people.find((p: { id: number }) => p.id === guest.id)).toMatchObject({ exempt: false, required: true, deadline: Date.now() + 7 * DAY });
    expect((await g.get("/shared-with-me")).status).toBe(200);
    expect((await g.get("/me/two-step")).data).toMatchObject({ required: true, exempt: false, blocked: false });

    vi.setSystemTime(Date.now() + 7 * DAY + 60_000);
    expect((await g.get("/shared-with-me")).status).toBe(403);

    expect((await owner.post("/settings/two-step/exempt", { userId: guest.id })).data.exempt).toEqual([expect.objectContaining({ id: guest.id, at: Date.now() })]);
    expect((await g.get("/shared-with-me")).status).toBe(200);
  });

  it("only tells the person they're exempt while the policy would cover them", async () => {
    const { owner, guest } = await policyWithGuest("everyone", 7);
    await owner.post("/settings/two-step/exempt", { userId: guest.id });
    const g = (await signIn(GUEST)).c;
    expect((await g.get("/me/two-step")).data).toMatchObject({ exempt: true, required: false });
    await owner.patch("/settings/two-step", { policy: "off" });
    expect((await g.get("/me/two-step")).data).toMatchObject({ exempt: false, required: false });
    const person = (await owner.get("/settings/two-step")).data.people.find((p: { id: number }) => p.id === guest.id);
    expect(person.exempt).toBe(true);
  });

  it("lets an exempt person turn two-step off", async () => {
    const { owner, guest } = await policyWithGuest();
    const g = (await signIn(GUEST)).c;
    const secret = await enrol(g);
    const code = () => totpCode(secret, Date.now() + STEP_MS);
    expect((await g.post("/me/two-step/off", { code: code() })).status).toBe(403);
    await owner.post("/settings/two-step/exempt", { userId: guest.id });
    expect((await g.post("/me/two-step/off", { code: code() })).status).toBe(200);
  });

  it("checks who and what can be exempted", async () => {
    const { owner, guest } = await policyWithGuest();
    const ownerId = (await owner.get("/state")).data.me.id;
    expect((await owner.post("/settings/two-step/exempt", { userId: ownerId })).data.error.code).toBe("owner_not_exempt");
    expect((await owner.post("/settings/two-step/exempt", { userId: "1 or 1=1" })).status).toBe(400);
    expect((await owner.post("/settings/two-step/exempt", {})).status).toBe(400);
    expect((await owner.post("/settings/two-step/exempt", { userId: 9999 })).status).toBe(404);
    expect((await owner.del("/settings/two-step/exempt/abc")).status).toBe(400);
    const g = (await signIn(GUEST)).c;
    expect((await g.post("/settings/two-step/exempt", { userId: guest.id })).status).toBe(403);
    expect((await g.del(`/settings/two-step/exempt/${guest.id}`)).status).toBe(403);
    expect((await new Client().post("/settings/two-step/exempt", { userId: guest.id })).status).toBe(401);
  });

  it("goes away with the account", async () => {
    const { owner, guest } = await policyWithGuest();
    await owner.post("/settings/two-step/exempt", { userId: guest.id });
    getDb().prepare("delete from users where id = ?").run(guest.id);
    expect((await owner.get("/settings/two-step")).data.exempt).toEqual([]);
  });
});

describe("email reminders", () => {
  it("is hidden and refused while email isn't set up", async () => {
    const { owner } = await policyWithGuest();
    const r = await owner.get("/settings/two-step");
    expect(r.data).toMatchObject({ mail: false, remind: false });
    const on = await owner.patch("/settings/two-step", { remind: true });
    expect(on.status).toBe(400);
    expect(on.data.error.code).toBe("mail_off");
    expect((await owner.patch("/settings/two-step", { remind: "yes" })).status).toBe(400);
  });

  it("reminds people at most every few days, only before their deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-21T10:00:00Z"));
    mail.on = true;
    const { owner, guest } = await policyWithGuest("everyone", 7);
    expect(await sendTwoStepReminders()).toBe(0);
    const on = await owner.patch("/settings/two-step", { remind: true });
    expect(on.status).toBe(200);
    expect(on.data).toMatchObject({ mail: true, remind: true });

    expect(await sendTwoStepReminders()).toBe(1);
    expect(mail.outbox).toHaveLength(1);
    expect(mail.outbox[0].to).toBe(guest.email);
    expect(mail.outbox[0].subject).toBe("Turn on two-step sign-in for Sen Home");
    expect(mail.outbox[0].text).toContain("http://drey.test/account#two-step");
    expect(mail.outbox[0].text).toContain("Saturday, 28 November 2026");
    expect(await sendTwoStepReminders()).toBe(0);

    vi.setSystemTime(Date.now() + 2 * DAY);
    expect(await sendTwoStepReminders()).toBe(0);
    vi.setSystemTime(Date.now() + DAY + 60_000);
    expect(await sendTwoStepReminders()).toBe(1);

    vi.setSystemTime(Date.now() + 5 * DAY);
    expect(await sendTwoStepReminders()).toBe(0);
    expect(mail.outbox).toHaveLength(2);
  });

  it("skips people who are set up, exempt or past their time, and retries a failed send", async () => {
    mail.on = true;
    const { owner, guest } = await policyWithGuest("everyone", 7);
    await owner.patch("/settings/two-step", { remind: true });
    const other = createGuest({ email: "ananya@example.com", name: "Ananya Kar", password: "another-password-1" });

    await owner.post("/settings/two-step/exempt", { userId: guest.id });
    mail.fail = true;
    expect(await sendTwoStepReminders()).toBe(0);
    mail.fail = false;
    expect(await sendTwoStepReminders()).toBe(1);
    expect(mail.outbox.map((m) => m.to)).toEqual([other.email]);

    const a = (await signIn({ email: other.email, password: "another-password-1" })).c;
    await enrol(a);
    await owner.del(`/settings/two-step/exempt/${guest.id}`);
    await owner.patch("/settings/two-step", { remind: false });
    expect(await sendTwoStepReminders()).toBe(0);
    await owner.patch("/settings/two-step", { remind: true });
    expect(await sendTwoStepReminders()).toBe(1);
    expect(mail.outbox.at(-1)!.to).toBe(guest.email);

    await owner.patch("/settings/two-step", { policy: "owner" });
    getDb().prepare("delete from two_step_reminders").run();
    expect(await sendTwoStepReminders()).toBe(0);
  });

  it("sends nothing when there's no time left", async () => {
    mail.on = true;
    const { owner } = await policyWithGuest("everyone", 0);
    await owner.patch("/settings/two-step", { remind: true });
    expect(await sendTwoStepReminders()).toBe(0);
  });
});
