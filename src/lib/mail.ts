import { publicUrl } from "./config";
import { decrypt } from "./crypto";
import { mailSecretSealed } from "./settings";

function transportOptions(): string | Record<string, unknown> | null {
  const m = mailSecretSealed();
  if (m.host) {
    return {
      host: m.host,
      port: m.port ?? 587,
      secure: !!m.secure,
      auth: m.user ? { user: m.user, pass: m.password ? decrypt(m.password) : "" } : undefined,
    };
  }
  return process.env.SMTP_URL || null;
}

function fromAddress(): string {
  const m = mailSecretSealed();
  return m.from || process.env.SMTP_FROM || `Drey <no-reply@${new URL(publicUrl()).hostname}>`;
}

export function mailEnabled(): boolean {
  return !!transportOptions();
}

async function deliver(to: string, subject: string, text: string) {
  const opts = transportOptions();
  if (!opts) throw new Error("Email isn't set up.");
  const nodemailer = await import("nodemailer");
  const transport = nodemailer.createTransport(opts as Parameters<typeof nodemailer.createTransport>[0]);
  await transport.sendMail({ from: fromAddress(), to, subject, text });
}

export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  if (!mailEnabled()) return false;
  try {
    await deliver(to, subject, text);
    return true;
  } catch (err) {
    console.error("[drey] email failed:", (err as Error).message);
    return false;
  }
}

export async function testMail(to: string): Promise<string | null> {
  try {
    await deliver(to, "Drey test email", "Email from Drey works. Invites, reset links and reminders will arrive like this.");
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}
