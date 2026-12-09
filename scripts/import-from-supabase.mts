/**
 * One-off import of an existing Supabase project into a fresh SQLite database.
 *
 *   SUPABASE_DB_URL="postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres" \
 *   DATABASE_PATH=./data/wts.db \
 *   npm run import:supabase
 *
 * - Keeps all ids (UUIDs), so links and APP_CONFIG.author.profileId stay valid.
 * - Copies bcrypt password hashes from auth.users: users keep their current passwords.
 * - Refuses to write into a database that already contains users.
 *
 * Runs with Node >= 22.18 (built-in TypeScript type stripping).
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { MIGRATIONS } from "../src/lib/db/migrations.ts";

const sourceUrl = process.env.SUPABASE_DB_URL;
const target = process.env.DATABASE_PATH || "./data/wts.db";

if (!sourceUrl) {
  console.error("Set SUPABASE_DB_URL (Supabase → Project Settings → Database → Connection string, session pooler).");
  process.exit(1);
}

const iso = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
};

// ---------------------------------------------------------------- target
fs.mkdirSync(path.dirname(target), { recursive: true });
const db = new Database(target);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = OFF");
const version = db.pragma("user_version", { simple: true }) as number;
for (let v = version; v < MIGRATIONS.length; v++) {
  db.exec(MIGRATIONS[v]);
  db.pragma(`user_version = ${v + 1}`);
}
const existing = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
if (existing > 0) {
  console.error(`Target ${target} already contains ${existing} users – aborting. Use an empty database file.`);
  process.exit(1);
}

// ---------------------------------------------------------------- source
const url = new URL(sourceUrl);
url.searchParams.delete("sslmode");
const isLocal = ["localhost", "127.0.0.1"].includes(url.hostname);
const client = new pg.Client({
  connectionString: url.toString(),
  ssl: isLocal ? false : { rejectUnauthorized: false },
});
await client.connect();

const q = async (sql: string) => (await client.query(sql)).rows as Record<string, any>[];
const hasColumn = async (table: string, column: string) =>
  (
    await client.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2",
      [table, column]
    )
  ).rowCount! > 0;

const users = await q(
  `SELECT id, email, encrypted_password, email_confirmed_at, raw_user_meta_data, created_at, updated_at
     FROM auth.users WHERE deleted_at IS NULL`
);
const profiles = await q("SELECT * FROM public.profiles");
const tournaments = await q("SELECT * FROM public.tournaments");
const participants = await q("SELECT * FROM public.tournament_participants");
const matches = await q("SELECT * FROM public.matches");
const games = await q("SELECT * FROM public.match_games");
const favorites = await q("SELECT * FROM public.user_favorites");
const medals = await q("SELECT * FROM public.tournament_medals");
const matchesHaveCreatedAt = await hasColumn("matches", "created_at");
await client.end();

// ---------------------------------------------------------------- copy
const now = new Date().toISOString();

db.transaction(() => {
  const insUser = db.prepare(
    `INSERT INTO users (id, email, password_hash, email_verified_at, language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  for (const u of users) {
    if (!u.email) continue;
    const lang = u.raw_user_meta_data?.language;
    insUser.run(
      u.id,
      String(u.email).toLowerCase(),
      u.encrypted_password || "!", // no password (e.g. OAuth) → user has to use "forgot password"
      iso(u.email_confirmed_at),
      ["pl", "en", "system"].includes(lang) ? lang : "system",
      iso(u.created_at) ?? now,
      iso(u.updated_at) ?? now
    );
  }

  const insProfile = db.prepare(
    "INSERT INTO profiles (id, nickname, avatar_url, type, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  );
  for (const p of profiles) {
    insProfile.run(p.id, p.nickname ?? "?", p.avatar_url ?? null, p.type, p.owner_id ?? null, iso(p.created_at) ?? now);
  }

  const insTournament = db.prepare("INSERT INTO tournaments (id, created_by, name, status, created_at) VALUES (?, ?, ?, ?, ?)");
  for (const t of tournaments) insTournament.run(t.id, t.created_by, t.name, t.status, iso(t.created_at) ?? now);

  const insParticipant = db.prepare("INSERT INTO tournament_participants (tournament_id, profile_id) VALUES (?, ?)");
  for (const p of participants) insParticipant.run(p.tournament_id, p.profile_id);

  const insMatch = db.prepare(
    `INSERT INTO matches (id, player1_id, player2_id, score1, score2, timestamp, created_at, created_by, tournament_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const m of matches) {
    const ts = iso(m.timestamp) ?? now;
    insMatch.run(
      m.id,
      m.player1_id,
      m.player2_id,
      m.score1 ?? 0,
      m.score2 ?? 0,
      ts,
      (matchesHaveCreatedAt ? iso(m.created_at) : null) ?? ts,
      m.created_by ?? null,
      m.tournament_id ?? null
    );
  }

  const insGame = db.prepare("INSERT INTO match_games (match_id, game_index, p1_score, p2_score) VALUES (?, ?, ?, ?)");
  for (const g of games) insGame.run(g.match_id, g.game_index, g.p1_score, g.p2_score);

  const insFav = db.prepare("INSERT INTO user_favorites (user_id, profile_id) VALUES (?, ?)");
  for (const f of favorites) insFav.run(f.user_id, f.profile_id);

  const insMedal = db.prepare("INSERT INTO tournament_medals (id, tournament_id, profile_id, medal) VALUES (?, ?, ?, ?)");
  for (const m of medals) insMedal.run(m.id, m.tournament_id, m.profile_id, m.medal);

  // Drop rows that reference missing parents (Supabase may contain orphans), until consistent.
  for (;;) {
    const violations = db.prepare("PRAGMA foreign_key_check").all() as { table: string; rowid: number; parent: string }[];
    if (violations.length === 0) break;
    for (const v of violations) {
      console.warn(`  skipping ${v.table} row ${v.rowid}: missing ${v.parent}`);
      db.prepare(`DELETE FROM "${v.table}" WHERE rowid = ?`).run(v.rowid);
    }
  }
})();

db.pragma("foreign_keys = ON");

const count = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
console.log(`Imported into ${target}:`);
for (const t of ["users", "profiles", "tournaments", "tournament_participants", "matches", "match_games", "user_favorites", "tournament_medals"]) {
  console.log(`  ${t.padEnd(24)} ${count(t)}`);
}
db.close();
