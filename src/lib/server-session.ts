import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { WANTED_PATH_HEADER, signInHref } from "@/client/redirect";
import { SESSION_COOKIE, getOwner, userFromSession, dreyName, type User } from "./auth";
import { originFrom } from "./config";

export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  return userFromSession(jar.get(SESSION_COOKIE)?.value);
}

export async function requirePageUser(): Promise<User> {
  if (!getOwner()) redirect("/setup");
  const user = await currentUser();
  if (!user) redirect(signInHref((await headers()).get(WANTED_PATH_HEADER)));
  return user;
}

export async function requirePageOwner(): Promise<User> {
  const user = await requirePageUser();
  if (user.role !== "owner") redirect("/shared");
  return user;
}

// Links made while drawing a page start with the same address the API would give them.
export async function pageOrigin(): Promise<string> {
  const sent = await headers();
  return originFrom((name) => sent.get(name), { host: "localhost:3000", proto: "http" });
}

export { dreyName };
