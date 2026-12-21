// Passwords, tokens, and "who is making this request".
//
// One mechanism serves both the website and the MCP server: a random token.
// The browser keeps it in an httpOnly cookie; API and MCP clients send it as
// "Authorization: Bearer <token>". The database stores only its SHA-256 hash.

import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";

import { db } from "../db/client";
import { tokens, users, type TOKEN_KINDS } from "../db/schema";
import { AppError } from "./errors";

export type User = typeof users.$inferSelect;
type TokenKind = (typeof TOKEN_KINDS)[number];

const scryptAsync = promisify(scrypt) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

// ---------- passwords ----------

/** Hash a password with scrypt and a fresh random salt. Stored as "scrypt:<salt>:<hash>". */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, hashHex] = stored.split(":");
  if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scryptAsync(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected); // constant-time comparison
}

// ---------- tokens ----------

export const SESSION_COOKIE = "twiggy_session";
const DAY_MS = 24 * 60 * 60 * 1000;
export const TOKEN_LIFETIME_DAYS: Record<TokenKind, number> = { session: 30, mcp: 90, eval: 30 };

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Create a token for a user and return it. This is the only time the raw token exists on our side. */
export async function issueToken(userId: string, kind: TokenKind): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.insert(tokens).values({
    userId,
    kind,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + TOKEN_LIFETIME_DAYS[kind] * DAY_MS),
  });
  return token;
}

export async function revokeToken(token: string): Promise<void> {
  await db.delete(tokens).where(eq(tokens.tokenHash, hashToken(token)));
}

/** The user a token belongs to and when it expires, or null if it is unknown or expired. */
export async function lookupToken(token: string): Promise<{ user: User; expiresAt: Date } | null> {
  const rows = await db
    .select({ user: users, expiresAt: tokens.expiresAt })
    .from(tokens)
    .innerJoin(users, eq(tokens.userId, users.id))
    .where(and(eq(tokens.tokenHash, hashToken(token)), gt(tokens.expiresAt, new Date())))
    .limit(1);
  return rows[0] ?? null;
}

export async function userForToken(token: string): Promise<User | null> {
  return (await lookupToken(token))?.user ?? null;
}

// ---------- requests ----------

/** The token on a request: a Bearer header if present, otherwise the session cookie. */
export async function tokenFromRequest(request: Request): Promise<string | null> {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (bearer) return bearer;
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

/** The signed-in user, or a 401 error. Every protected route starts with this. */
export async function requireUser(request: Request): Promise<User> {
  const token = await tokenFromRequest(request);
  const user = token ? await userForToken(token) : null;
  if (!user) {
    throw new AppError("UNAUTHENTICATED", "Sign in, or send a valid token as 'Authorization: Bearer <token>'.");
  }
  return user;
}

export async function setSessionCookie(token: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, // page scripts cannot read it
    sameSite: "lax", // not sent on cross-site POSTs
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: (TOKEN_LIFETIME_DAYS.session * DAY_MS) / 1000,
  });
}

export async function clearSessionCookie(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}
