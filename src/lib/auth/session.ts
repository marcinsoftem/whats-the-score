import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getDb, nowIso } from "@/lib/db";

export const SESSION_COOKIE = "wts_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SESSION_RENEW_MS = 15 * 24 * 60 * 60 * 1000; // extend when less than 15 days left

export type SessionUser = {
  id: string;
  email: string;
  nickname: string;
  avatarUrl: string | null;
  language: string;
};

export class AuthError extends Error {
  constructor() {
    super("Not authenticated");
  }
}

export const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

function cookieSecure() {
  if (process.env.COOKIE_SECURE) return process.env.COOKIE_SECURE !== "false";
  return process.env.NODE_ENV === "production";
}

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + SESSION_TTL_MS);
  const db = getDb();

  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(nowIso());
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").run(
    sha256(token),
    userId,
    expires.toISOString()
  );

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
  }
  store.delete(SESSION_COOKIE);
}

/** Returns the logged-in user, or null. Safe to call from Server Components. */
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.expires_at, u.id, u.email, u.language, u.email_verified_at, p.nickname, p.avatar_url
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         LEFT JOIN profiles p ON p.id = u.id
        WHERE s.token_hash = ?`
    )
    .get(sha256(token)) as
    | {
        expires_at: string;
        id: string;
        email: string;
        language: string;
        email_verified_at: string | null;
        nickname: string | null;
        avatar_url: string | null;
      }
    | undefined;

  if (!row || !row.email_verified_at) return null;

  const expiresAt = new Date(row.expires_at).getTime();
  if (expiresAt < Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(sha256(token));
    return null;
  }

  // Sliding expiration (DB only – cookies cannot be written from Server Components)
  if (expiresAt - Date.now() < SESSION_RENEW_MS) {
    try {
      const expires = new Date(Date.now() + SESSION_TTL_MS);
      db.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?").run(expires.toISOString(), sha256(token));
      store.set(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: cookieSecure(),
        sameSite: "lax",
        path: "/",
        expires,
      });
    } catch {
      // Called during render: cookie stays as is, it will be refreshed by the next server action.
    }
  }

  return {
    id: row.id,
    email: row.email,
    nickname: row.nickname || row.email.split("@")[0],
    avatarUrl: row.avatar_url,
    language: row.language,
  };
}

/** Like getSessionUser, but throws when nobody is logged in. Use in server actions. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthError();
  return user;
}
