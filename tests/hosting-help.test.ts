import { describe, expect, it } from "vitest";
import { addressHelp, photoTextHelp, resetPasswordHelp, updateSteps } from "@/client/hosting-help";
import { hosting } from "@/lib/hosting";

describe("help that depends on where Drey runs", () => {
  it("recognises a hosting service, Docker and a plain server", () => {
    expect(hosting({ RAILWAY_ENVIRONMENT: "production" }, true)).toEqual({ kind: "host", name: "Railway" });
    expect(hosting({}, true)).toEqual({ kind: "docker", name: null });
    expect(hosting({}, false)).toEqual({ kind: "server", name: null });
  });

  it("keeps Docker steps away from installs that do not use Docker", () => {
    const railway = hosting({ RAILWAY_PROJECT_ID: "x" }, true);
    expect(addressHelp(railway)).toBe("Set by your host, Railway, in the setting named DREY_PUBLIC_URL.");
    expect(updateSteps(railway)).toEqual([]);
    expect(resetPasswordHelp(railway).command).toBe("npm run drey -- reset-password");
    expect(addressHelp({ kind: "server", name: null })).not.toContain("Docker");
    expect(addressHelp({ kind: "docker", name: null })).toContain("Docker");
    expect(resetPasswordHelp({ kind: "docker", name: null }).command).toContain("docker compose exec");
    expect(updateSteps({ kind: "server", name: null })[0].code).not.toContain("docker");
  });

  it("gives a next step for text in photos that fits the install", () => {
    const railway = photoTextHelp({ kind: "host", name: "Railway" });
    expect(railway).toMatch(/^Redeploy Drey in Railway/);
    expect(railway).toContain("tesseract-ocr");
    expect(photoTextHelp({ kind: "docker", name: null })).toContain("docker compose up -d --build");
    const server = photoTextHelp({ kind: "server", name: null });
    expect(server).toContain("tesseract-ocr");
    expect(server).not.toMatch(/docker/i);
    for (const h of [{ kind: "host", name: "Railway" }, { kind: "docker", name: null }, { kind: "server", name: null }] as const) expect(photoTextHelp(h)).toContain("text-reading tool");
  });
});
