"use server";

import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getDb, nowIso } from "@/lib/db";
import { sendCodeEmail } from "@/lib/email/send";
import {
  createSession,
  destroySession,
  getSessionUser,
  requireUser,
  sha256,
  type SessionUser,
} from "./session";
import { clientIp, rateLimit } from "./rate-limit";

export type AuthErrorCode =
  | "invalidEmail"
  | "passwordTooShort"
  | "nicknameInvalid"
  | "nicknameTaken"
  | "emailTaken"
  | "invalidCredentials"
  | "emailNotConfirmed"
  | "invalidCode"
  | "samePassword"
  | "rateLimit"
  | "generic";

export type AuthResult = { ok: true } | { ok: false; error: AuthErrorCode };

const fail = (error: AuthErrorCode): AuthResult => ({ ok: false, error });
const OK: AuthResult = { ok: true };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_TTL = { signup: 24 * 60 * 60 * 1000, recovery: 60 * 60 * 1000 };
const MAX_CODE_ATTEMPTS = 5;
const MIN = 60 * 1000;

type Purpose = "signup" | "recovery";
type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  email_verified_at: string | null;
  language: string;
};

const normalizeEmail = (email: string) => String(email || "").trim().toLowerCase();

function findUserByEmail(email: string) {
  return getDb().prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRow | undefined;
}

async function issueCode(user: UserRow, purpose: Purpose) {
  const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  getDb()
    .prepare(
      `INSERT INTO auth_codes (user_id, purpose, code_hash, attempts, expires_at)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT (user_id, purpose) DO UPDATE SET
         code_hash = excluded.code_hash, attempts = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`
    )
    .run(user.id, purpose, sha256(code), new Date(Date.now() + CODE_TTL[purpose]).toISOString());
  await sendCodeEmail(user.email, purpose, user.language, code);
}

function consumeCode(userId: string, purpose: Purpose, code: string): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT code_hash, attempts, expires_at FROM auth_codes WHERE user_id = ? AND purpose = ?")
    .get(userId, purpose) as { code_hash: string; attempts: number; expires_at: string } | undefined;

  if (!row || row.attempts >= MAX_CODE_ATTEMPTS || new Date(row.expires_at).getTime() < Date.now()) {
    return false;
  }

  const a = Buffer.from(sha256(String(code).trim()));
  const b = Buffer.from(row.code_hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    db.prepare("UPDATE auth_codes SET attempts = attempts + 1 WHERE user_id = ? AND purpose = ?").run(userId, purpose);
    return false;
  }

  db.prepare("DELETE FROM auth_codes WHERE user_id = ? AND purpose = ?").run(userId, purpose);
  return true;
}

// ---------------------------------------------------------------------------

export async function getCurrentUser(): Promise<SessionUser | null> {
  return getSessionUser();
}

export async function signUp(input: {
  email: string;
  password: string;
  nickname: string;
  avatarUrl: string | null;
  language: string;
  inviteId?: string | null;
}): Promise<AuthResult> {
  const email = normalizeEmail(input.email);
  const nickname = String(input.nickname || "").trim();
  const password = String(input.password || "");

  if (!EMAIL_RE.test(email)) return fail("invalidEmail");
  if (password.length < 6) return fail("passwordTooShort");
  if (!nickname || nickname.length > 10) return fail("nicknameInvalid");
  if (!rateLimit(`signup:${await clientIp()}`, 5, 15 * MIN)) return fail("rateLimit");

  const db = getDb();
  if (findUserByEmail(email)) return fail("emailTaken");

  const taken = db
    .prepare("SELECT 1 FROM profiles WHERE type = 'real' AND lower(nickname) = lower(?)")
    .get(nickname);
  if (taken) return fail("nicknameTaken");

  const userId = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(password, 10);
  const language = input.language === "en" ? "en" : input.language === "pl" ? "pl" : "system";
  const inviteId = input.inviteId && UUID_RE.test(input.inviteId) ? input.inviteId : null;

  try {
    db.transaction(() => {
      db.prepare("INSERT INTO users (id, email, password_hash, language) VALUES (?, ?, ?, ?)").run(
        userId,
        email,
        passwordHash,
        language
      );
      db.prepare("INSERT INTO profiles (id, nickname, avatar_url, type) VALUES (?, ?, ?, 'real')").run(
        userId,
        nickname,
        input.avatarUrl || null
      );

      // Registration from an invite link: take over the virtual player's history.
      if (inviteId) {
        const invited = db.prepare("SELECT id FROM profiles WHERE id = ? AND type = 'virtual'").get(inviteId);
        if (invited) {
          db.prepare("UPDATE matches SET player1_id = ? WHERE player1_id = ?").run(userId, inviteId);
          db.prepare("UPDATE matches SET player2_id = ? WHERE player2_id = ?").run(userId, inviteId);
          db.prepare("UPDATE OR IGNORE tournament_participants SET profile_id = ? WHERE profile_id = ?").run(userId, inviteId);
          db.prepare("UPDATE OR IGNORE tournament_medals SET profile_id = ? WHERE profile_id = ?").run(userId, inviteId);
          db.prepare("UPDATE OR IGNORE user_favorites SET profile_id = ? WHERE profile_id = ?").run(userId, inviteId);
          db.prepare("DELETE FROM profiles WHERE id = ?").run(inviteId);
        }
      }
    })();
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (String(e?.code).startsWith("SQLITE_CONSTRAINT")) {
      return fail(String(e.message).includes("profiles") ? "nicknameTaken" : "emailTaken");
    }
    console.error("signUp failed:", err);
    return fail("generic");
  }

  try {
    await issueCode(findUserByEmail(email)!, "signup");
  } catch (err) {
    console.error("Sending signup e-mail failed:", err);
  }
  return OK;
}

export async function signIn(rawEmail: string, password: string): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  if (!EMAIL_RE.test(email)) return fail("invalidEmail");
  if (!rateLimit(`login:${await clientIp()}:${email}`, 10, 15 * MIN)) return fail("rateLimit");

  const user = findUserByEmail(email);
  const valid =
    user && user.password_hash.startsWith("$2")
      ? await bcrypt.compare(String(password || ""), user.password_hash)
      : false;
  if (!user || !valid) return fail("invalidCredentials");
  if (!user.email_verified_at) return fail("emailNotConfirmed");

  await createSession(user.id);
  return OK;
}

export async function signOut(): Promise<void> {
  await destroySession();
}

export async function verifySignupCode(rawEmail: string, code: string): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  if (!rateLimit(`verify:${await clientIp()}`, 20, 15 * MIN)) return fail("rateLimit");

  const user = findUserByEmail(email);
  if (!user || !consumeCode(user.id, "signup", code)) return fail("invalidCode");

  getDb()
    .prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?")
    .run(nowIso(), nowIso(), user.id);
  await createSession(user.id);
  return OK;
}

export async function resendSignupCode(rawEmail: string): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  if (!rateLimit(`resend:${email}`, 1, MIN) || !rateLimit(`resend-ip:${await clientIp()}`, 10, 15 * MIN)) {
    return fail("rateLimit");
  }

  const user = findUserByEmail(email);
  if (user && !user.email_verified_at) {
    try {
      await issueCode(user, "signup");
    } catch (err) {
      console.error("Resending signup e-mail failed:", err);
      return fail("generic");
    }
  }
  return OK;
}

export async function requestPasswordReset(rawEmail: string): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  if (!EMAIL_RE.test(email)) return fail("invalidEmail");
  if (!rateLimit(`recover:${email}`, 1, MIN) || !rateLimit(`recover-ip:${await clientIp()}`, 10, 15 * MIN)) {
    return fail("rateLimit");
  }

  // Do not reveal whether the account exists.
  const user = findUserByEmail(email);
  if (user) {
    try {
      await issueCode(user, "recovery");
    } catch (err) {
      console.error("Sending recovery e-mail failed:", err);
      return fail("generic");
    }
  }
  return OK;
}

export async function verifyRecoveryCode(rawEmail: string, code: string): Promise<AuthResult> {
  const email = normalizeEmail(rawEmail);
  if (!rateLimit(`verify:${await clientIp()}`, 20, 15 * MIN)) return fail("rateLimit");

  const user = findUserByEmail(email);
  if (!user || !consumeCode(user.id, "recovery", code)) return fail("invalidCode");

  // The code proves ownership of the mailbox, so it also confirms the address.
  getDb()
    .prepare("UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?")
    .run(nowIso(), nowIso(), user.id);
  await createSession(user.id);
  return OK;
}

export async function updatePassword(password: string): Promise<AuthResult> {
  const me = await requireUser();
  if (String(password || "").length < 6) return fail("passwordTooShort");

  const db = getDb();
  const { password_hash } = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(me.id) as {
    password_hash: string;
  };
  if (password_hash.startsWith("$2") && (await bcrypt.compare(password, password_hash))) return fail("samePassword");

  const hash = await bcrypt.hash(password, 10);
  db.transaction(() => {
    db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").run(hash, nowIso(), me.id);
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(me.id); // log out everywhere
  })();
  await destroySession();
  return OK;
}

export async function setLanguagePreference(language: string): Promise<void> {
  const me = await getSessionUser();
  if (!me) return;
  const value = ["pl", "en", "system"].includes(language) ? language : "system";
  getDb().prepare("UPDATE users SET language = ?, updated_at = ? WHERE id = ?").run(value, nowIso(), me.id);
}
