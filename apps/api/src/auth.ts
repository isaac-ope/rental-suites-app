/**
 * Password hashing and session tokens.
 *
 * scrypt from node:crypto — no bcrypt native dependency, which keeps the
 * Windows install and the deploy image free of a compile step.
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, expectedHex] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !expectedHex) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Sessions are opaque tokens held in memory for the process lifetime.
 * That is honest for a single-instance deploy; when the API scales out,
 * swap this map for a signed JWT or a Redis store without touching routes.
 */
export class SessionStore {
  private readonly sessions = new Map<string, { userId: string; createdAt: string }>();

  create(userId: string): string {
    const token = randomBytes(24).toString("hex");
    this.sessions.set(token, { userId, createdAt: new Date().toISOString() });
    return token;
  }

  userIdFor(token: string | undefined): string | undefined {
    if (!token) return undefined;
    return this.sessions.get(token)?.userId;
  }

  destroy(token: string): void {
    this.sessions.delete(token);
  }

  count(): number {
    return this.sessions.size;
  }
}