import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { getDb, now } from "./db";
import { randomToken } from "./crypto";
import { badRequest, unauthorized } from "./errors";
import { dreyName, getUser, type User } from "./auth";

type PasskeyRow = { id: string; user_id: number; public_key: Uint8Array; counter: number; transports: string | null; name: string | null; created_at: number; last_used_at: number | null };

function rp(origin: string) {
  return { rpID: new URL(origin).hostname, origin };
}

function saveChallenge(challenge: string, purpose: string, userId: number | null): string {
  const id = randomToken(16);
  getDb().prepare("insert into challenges (id, challenge, user_id, purpose, expires_at) values (?, ?, ?, ?, ?)").run(id, challenge, userId, purpose, now() + 5 * 60_000);
  return id;
}

function takeChallenge(id: string, purpose: string): { challenge: string; user_id: number | null } {
  const row = getDb().prepare("select challenge, user_id, purpose, expires_at from challenges where id = ?").get(id) as
    | { challenge: string; user_id: number | null; purpose: string; expires_at: number }
    | undefined;
  getDb().prepare("delete from challenges where id = ?").run(id);
  if (!row || row.purpose !== purpose || row.expires_at < now()) throw badRequest("The passkey request timed out. Try again.");
  return row;
}

export function listPasskeys(userId: number) {
  return (getDb().prepare("select id, name, created_at, last_used_at from passkeys where user_id = ? order by created_at").all(userId) as Pick<
    PasskeyRow,
    "id" | "name" | "created_at" | "last_used_at"
  >[]).map((p) => ({ id: p.id, name: p.name, createdAt: p.created_at, lastUsedAt: p.last_used_at }));
}

export function deletePasskey(userId: number, id: string) {
  getDb().prepare("delete from passkeys where user_id = ? and id = ?").run(userId, id);
}

export async function registrationOptions(user: User, origin: string) {
  const existing = getDb().prepare("select id, transports from passkeys where user_id = ?").all(user.id) as Pick<PasskeyRow, "id" | "transports">[];
  const options = await generateRegistrationOptions({
    rpName: dreyName(),
    rpID: rp(origin).rpID,
    userName: user.email,
    userDisplayName: user.name,
    userID: new TextEncoder().encode(String(user.id)),
    attestationType: "none",
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports ? (JSON.parse(c.transports) as AuthenticatorTransport[]) : undefined })),
    authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
  });
  return { challengeId: saveChallenge(options.challenge, "register", user.id), options };
}

export async function verifyRegistration(user: User, origin: string, challengeId: string, response: RegistrationResponseJSON, name?: string) {
  const c = takeChallenge(challengeId, "register");
  if (c.user_id !== user.id) throw badRequest("The passkey request doesn't match this account.");
  const { rpID } = rp(origin);
  const result = await verifyRegistrationResponse({ response, expectedChallenge: c.challenge, expectedOrigin: origin, expectedRPID: rpID });
  if (!result.verified || !result.registrationInfo) throw badRequest("The passkey couldn't be verified.");
  const cred = result.registrationInfo.credential;
  getDb()
    .prepare("insert into passkeys (id, user_id, public_key, counter, transports, name, created_at) values (?, ?, ?, ?, ?, ?, ?)")
    .run(cred.id, user.id, cred.publicKey, cred.counter, cred.transports ? JSON.stringify(cred.transports) : null, name?.slice(0, 60) || "Passkey", now());
}

export async function authenticationOptions(origin: string) {
  const options = await generateAuthenticationOptions({ rpID: rp(origin).rpID, userVerification: "preferred" });
  return { challengeId: saveChallenge(options.challenge, "login", null), options };
}

export async function verifyAuthentication(origin: string, challengeId: string, response: AuthenticationResponseJSON): Promise<User> {
  const c = takeChallenge(challengeId, "login");
  const row = getDb().prepare("select * from passkeys where id = ?").get(response.id) as PasskeyRow | undefined;
  if (!row) throw unauthorized("This passkey isn't registered here.");
  const { rpID } = rp(origin);
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: c.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: row.id,
      publicKey: new Uint8Array(row.public_key),
      counter: row.counter,
      transports: row.transports ? (JSON.parse(row.transports) as AuthenticatorTransport[]) : undefined,
    },
  });
  if (!result.verified) throw unauthorized("The passkey couldn't be verified.");
  getDb().prepare("update passkeys set counter = ?, last_used_at = ? where id = ?").run(result.authenticationInfo.newCounter, now(), row.id);
  const user = getUser(row.user_id);
  if (!user) throw unauthorized();
  return user;
}
