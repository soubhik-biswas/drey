import { existsSync } from "node:fs";

export type Hosting = { kind: "docker" | "host" | "server"; name: string | null };

const HOSTS: [name: string, keys: string[]][] = [
  ["Railway", ["RAILWAY_ENVIRONMENT", "RAILWAY_PROJECT_ID", "RAILWAY_SERVICE_ID"]],
  ["Render", ["RENDER"]],
  ["Fly.io", ["FLY_APP_NAME"]],
  ["Heroku", ["DYNO"]],
  ["Koyeb", ["KOYEB_APP_NAME"]],
];

export function hosting(env: Record<string, string | undefined> = process.env, inContainer = existsSync("/.dockerenv")): Hosting {
  for (const [name, keys] of HOSTS) if (keys.some((k) => env[k])) return { kind: "host", name };
  return { kind: inContainer ? "docker" : "server", name: null };
}
