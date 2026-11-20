import { describe, expect, it, beforeEach } from "vitest";
import { freshEnv } from "./helpers";
import { decrypt, encrypt, hashPassword, sign, unsign, verifyPassword } from "@/lib/crypto";
import { ancestorsOf, keepBothName, kindOf, nameOf, normalizePrefix, parentOf, validateName } from "@/lib/paths";
import { can, covers, roleAt, type Principal, type ShareRow } from "@/lib/access";
import { corsAllows, corsRule } from "@/lib/buckets";
import { partSizeFor, cleanRelativePath } from "@/lib/uploads";
import { restoreStateOf } from "@/lib/files";
import { ftsQuery } from "@/lib/search";

beforeEach(() => {
  freshEnv();
});

describe("crypto", () => {
  it("hashes and verifies passwords", () => {
    const h = hashPassword("correct-horse-staple");
    expect(verifyPassword("correct-horse-staple", h)).toBe(true);
    expect(verifyPassword("wrong-password-here", h)).toBe(false);
    expect(verifyPassword("x", null)).toBe(false);
  });
  it("encrypts secrets and rejects tampering", () => {
    const sealed = encrypt("aws-secret");
    expect(sealed).not.toContain("aws-secret");
    expect(decrypt(sealed)).toBe("aws-secret");
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decrypt(parts.join("."))).toThrow();
  });
  it("signs values", () => {
    const s = sign("12:abc");
    expect(unsign(s)).toBe("12:abc");
    expect(unsign(s.slice(0, -2) + "xx")).toBeNull();
  });
});

describe("paths", () => {
  it("splits keys like S3 paths", () => {
    expect(parentOf("Photos/2026/goa.jpg")).toBe("Photos/2026/");
    expect(parentOf("Photos/2026/")).toBe("Photos/");
    expect(parentOf("top.txt")).toBe("");
    expect(nameOf("Photos/2026/")).toBe("2026");
    expect(ancestorsOf("a/b/c.txt")).toEqual(["a/", "a/b/"]);
    expect(normalizePrefix("/Photos")).toBe("Photos/");
    expect(normalizePrefix("")).toBe("");
  });
  it("detects kinds", () => {
    expect(kindOf("IMG_1.HEIC")).toBe("image");
    expect(kindOf("clip.mov")).toBe("video");
    expect(kindOf("notes.md")).toBe("text");
    expect(kindOf("laptop.tar.zst")).toBe("archive");
    expect(kindOf("noext")).toBe("other");
  });
  it("names copies when keeping both", () => {
    const taken = new Set(["a (1).jpg"]);
    expect(keepBothName("a.jpg", (c) => taken.has(c))).toBe("a (2).jpg");
    expect(keepBothName("README", () => false)).toBe("README (1)");
  });
  it("rejects bad names", () => {
    expect(() => validateName("a/b")).toThrow();
    expect(() => validateName("..")).toThrow();
    expect(() => validateName("  ")).toThrow();
    expect(cleanRelativePath("Trip/day 1/a.jpg")).toBe("Trip/day 1/a.jpg");
    expect(() => cleanRelativePath("Trip/../a.jpg")).toThrow();
  });
});

describe("access", () => {
  const share = (over: Partial<ShareRow>): ShareRow =>
    ({ id: 1, bucket_id: 1, target: "Wedding/", target_type: "folder", kind: "user", role: "viewer", ends_at: Date.now() + 1e6, stopped_at: null, ...over }) as ShareRow;
  it("matches folder and file targets", () => {
    expect(covers(share({}), "Wedding/a.jpg")).toBe(true);
    expect(covers(share({}), "Wedding 2/a.jpg")).toBe(false);
    expect(covers(share({ target: "a.pdf", target_type: "file" }), "a.pdf")).toBe(true);
    expect(covers(share({ target: "", target_type: "bucket" }), "anything")).toBe(true);
  });
  it("takes the strongest role", () => {
    const p: Principal = {
      type: "guest",
      user: { id: 2, email: "g@x.y", name: "G", role: "guest", created_at: 0, last_seen_at: 0 },
      shares: [share({}), share({ id: 2, target: "Wedding/Uploads/", role: "editor" })],
    };
    expect(roleAt(p, 1, "Wedding/x.jpg")).toBe("viewer");
    expect(roleAt(p, 1, "Wedding/Uploads/x.jpg")).toBe("editor");
    expect(roleAt(p, 1, "Other/x.jpg")).toBeNull();
    expect(roleAt(p, 2, "Wedding/x.jpg")).toBeNull();
    expect(can("uploader", "upload")).toBe(true);
    expect(can("uploader", "modify")).toBe(false);
    expect(can("editor", "share")).toBe(false);
  });
  it("locks a link with a password until unlocked", () => {
    const p: Principal = { type: "link", share: share({ kind: "link" }), unlocked: false };
    expect(roleAt(p, 1, "Wedding/a.jpg")).toBeNull();
    expect(roleAt({ ...p, unlocked: true }, 1, "Wedding/a.jpg")).toBe("viewer");
  });
});

describe("bucket rules", () => {
  it("recognises a CORS rule that works", () => {
    expect(corsAllows([corsRule("https://drive.example.com")], "https://drive.example.com")).toBe(true);
    expect(corsAllows([corsRule("https://other.example.com")], "https://drive.example.com")).toBe(false);
    expect(corsAllows([{ ...corsRule("https://drive.example.com"), ExposeHeaders: [] }], "https://drive.example.com")).toBe(false);
    expect(corsAllows(undefined, "https://drive.example.com")).toBe(false);
  });
  it("sizes parts to stay under 10,000", () => {
    expect(partSizeFor(100 * 1024 ** 2)).toBe(16 * 1024 ** 2);
    const big = 4 * 1024 ** 4;
    expect(Math.ceil(big / partSizeFor(big))).toBeLessThanOrEqual(10_000);
  });
  it("reads Glacier restore state", () => {
    expect(restoreStateOf("STANDARD", null)).toBe("none");
    expect(restoreStateOf("GLACIER", null)).toBe("archived");
    expect(restoreStateOf("GLACIER", 'ongoing-request="true"')).toBe("restoring");
    expect(restoreStateOf("DEEP_ARCHIVE", 'ongoing-request="false", expiry-date="x"')).toBe("restored");
  });
  it("quotes search terms for full text search", () => {
    expect(ftsQuery('venue "contract')).toBe('"venue"* """contract"*');
  });
});
