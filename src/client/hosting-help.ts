import type { Hosting } from "@/lib/hosting";

export function addressHelp(h: Hosting): string {
  if (h.kind === "docker") return "Set on the server, in the setting named DREY_PUBLIC_URL. With Docker, set DREY_DOMAIN in deploy/.env and Caddy renews the certificate.";
  if (h.kind === "host") return `Set by your host, ${h.name}, in the setting named DREY_PUBLIC_URL.`;
  return "Set on the server, in the setting named DREY_PUBLIC_URL.";
}

export function resetPasswordHelp(h: Hosting): { where: string; command: string } {
  if (h.kind === "docker") return { where: "On the server, in the deploy folder, run", command: "docker compose exec drey npm run drey -- reset-password" };
  if (h.kind === "host") return { where: `In ${h.name}, open a command line for Drey and run`, command: "npm run drey -- reset-password" };
  return { where: "On the server, in Drey’s folder, run", command: "npm run drey -- reset-password" };
}

export function updateSteps(h: Hosting): { title: string; code: string }[] {
  if (h.kind === "docker") return [{ title: "With Docker (the deploy folder)", code: "git pull\ncd deploy\ndocker compose up -d --build" }];
  if (h.kind === "server") return [{ title: "On the server, in Drey’s folder", code: "git pull\nnpm install\nnpm run build\nnpm start" }];
  return [];
}
