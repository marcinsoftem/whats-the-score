"use server";

import crypto from "node:crypto";
import { getDb, nowIso } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import type { ProfileRow } from "./common";
import { APP_CONFIG } from "@/lib/config";

export type PlayerResult = { ok: true; id: string } | { ok: false; error: "exists" | "invalid" | "notFound" };

const cleanNickname = (value: string) => String(value || "").trim();
const isValidNickname = (nick: string) => nick.length > 0 && nick.length <= 10;

/** Profiles the current user may pick: every real user and the user's own virtual players. */
export async function getPlayersData(): Promise<{ profiles: ProfileRow[]; favoriteIds: string[] }> {
  const me = await requireUser();
  const db = getDb();

  const profiles = db
    .prepare("SELECT * FROM profiles WHERE type = 'real' OR (type = 'virtual' AND owner_id = ?)")
    .all(me.id) as ProfileRow[];
  const favoriteIds = (
    db.prepare("SELECT profile_id FROM user_favorites WHERE user_id = ?").all(me.id) as { profile_id: string }[]
  ).map((f) => f.profile_id);

  return { profiles, favoriteIds };
}

export async function getProfile(id: string): Promise<ProfileRow | null> {
  await requireUser();
  return (getDb().prepare("SELECT * FROM profiles WHERE id = ?").get(id) as ProfileRow | undefined) ?? null;
}

/** Profil autora — domyślnego użytkownika APP_CONFIG.author (Ustawienia → O aplikacji). */
export async function getAuthorProfile(): Promise<{ nickname: string; avatarUrl: string | null } | null> {
  await requireUser();
  const row = getDb()
    .prepare(
      `SELECT p.nickname, p.avatar_url FROM users u JOIN profiles p ON p.id = u.id WHERE u.email = ?`
    )
    .get(APP_CONFIG.author.email) as { nickname: string; avatar_url: string | null } | undefined;
  return row ? { nickname: row.nickname, avatarUrl: row.avatar_url } : null;
}

export async function setFavorite(profileId: string, favorite: boolean): Promise<void> {
  const me = await requireUser();
  const db = getDb();
  if (favorite) {
    db.prepare("INSERT OR IGNORE INTO user_favorites (user_id, profile_id) VALUES (?, ?)").run(me.id, profileId);
  } else {
    db.prepare("DELETE FROM user_favorites WHERE user_id = ? AND profile_id = ?").run(me.id, profileId);
  }
}

function virtualNameTaken(ownerId: string, nickname: string, exceptId?: string) {
  return !!getDb()
    .prepare(
      "SELECT 1 FROM profiles WHERE type = 'virtual' AND owner_id = ? AND lower(nickname) = lower(?) AND id IS NOT ?"
    )
    .get(ownerId, nickname, exceptId ?? null);
}

export async function createVirtualPlayer(nickname: string, avatarUrl: string | null): Promise<PlayerResult> {
  const me = await requireUser();
  const nick = cleanNickname(nickname);
  if (!isValidNickname(nick)) return { ok: false, error: "invalid" };
  if (virtualNameTaken(me.id, nick)) return { ok: false, error: "exists" };

  const db = getDb();
  const id = crypto.randomUUID();
  db.transaction(() => {
    db.prepare("INSERT INTO profiles (id, nickname, avatar_url, type, owner_id) VALUES (?, ?, ?, 'virtual', ?)").run(
      id,
      nick,
      avatarUrl,
      me.id
    );
    // New players are automatically added to favorites
    db.prepare("INSERT OR IGNORE INTO user_favorites (user_id, profile_id) VALUES (?, ?)").run(me.id, id);
  })();
  return { ok: true, id };
}

export async function updateVirtualPlayer(id: string, nickname: string, avatarUrl: string | null): Promise<PlayerResult> {
  const me = await requireUser();
  const nick = cleanNickname(nickname);
  if (!isValidNickname(nick)) return { ok: false, error: "invalid" };
  if (virtualNameTaken(me.id, nick, id)) return { ok: false, error: "exists" };

  const res = getDb()
    .prepare("UPDATE profiles SET nickname = ?, avatar_url = ? WHERE id = ? AND type = 'virtual' AND owner_id = ?")
    .run(nick, avatarUrl, id, me.id);
  return res.changes > 0 ? { ok: true, id } : { ok: false, error: "notFound" };
}

/** Deletes one of the user's virtual players (their matches are removed by cascade). */
export async function deleteVirtualPlayer(id: string): Promise<void> {
  const me = await requireUser();
  getDb().prepare("DELETE FROM profiles WHERE id = ? AND type = 'virtual' AND owner_id = ?").run(id, me.id);
}

export async function profileHasMatches(id: string): Promise<boolean> {
  await requireUser();
  return !!getDb().prepare("SELECT 1 FROM matches WHERE player1_id = ? OR player2_id = ? LIMIT 1").get(id, id);
}

export async function updateMyProfile(
  nickname: string,
  avatarUrl: string | null
): Promise<{ ok: true } | { ok: false; error: "exists" | "invalid" }> {
  const me = await requireUser();
  const nick = cleanNickname(nickname);
  if (!isValidNickname(nick)) return { ok: false, error: "invalid" };

  const db = getDb();
  const taken = db
    .prepare("SELECT 1 FROM profiles WHERE type = 'real' AND lower(nickname) = lower(?) AND id != ?")
    .get(nick, me.id);
  if (taken) return { ok: false, error: "exists" };

  db.prepare("UPDATE profiles SET nickname = ?, avatar_url = ? WHERE id = ?").run(nick, avatarUrl, me.id);
  db.prepare("UPDATE users SET updated_at = ? WHERE id = ?").run(nowIso(), me.id);
  return { ok: true };
}
