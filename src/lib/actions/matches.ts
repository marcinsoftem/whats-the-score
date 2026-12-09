"use server";

import { getDb } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { ForbiddenError, hydrateMatches, type HydratedMatch, type MatchRow, type TournamentRow } from "./common";

/** Matches the current user played in, newest first. */
export async function listMyMatches(options: { limit?: number } = {}): Promise<HydratedMatch[]> {
  const me = await requireUser();
  const limit = options.limit && options.limit > 0 ? Math.floor(options.limit) : -1;
  const rows = getDb()
    .prepare(
      `SELECT * FROM matches
        WHERE player1_id = ? OR player2_id = ?
        ORDER BY created_at DESC, timestamp DESC
        LIMIT ?`
    )
    .all(me.id, me.id, limit) as MatchRow[];
  return hydrateMatches(rows);
}

export type MatchDetails = HydratedMatch & {
  tournament: Pick<TournamentRow, "created_by" | "status" | "created_at"> | null;
};

export async function getMatch(id: string): Promise<MatchDetails | null> {
  await requireUser();
  const db = getDb();
  const row = db.prepare("SELECT * FROM matches WHERE id = ?").get(id) as MatchRow | undefined;
  if (!row) return null;

  const [match] = hydrateMatches([row]);
  const tournament = row.tournament_id
    ? ((db.prepare("SELECT created_by, status, created_at FROM tournaments WHERE id = ?").get(row.tournament_id) as
        | MatchDetails["tournament"]
        | undefined) ?? null)
    : null;
  return { ...match, tournament };
}

export type SaveMatchInput = {
  id: string;
  player1_id: string;
  player2_id: string;
  timestamp: string;
  tournament_id?: string | null;
  games: { p1_score: number; p2_score: number }[];
};

/** Creates or updates a match together with all its games (replaces the games list). */
export async function saveMatch(input: SaveMatchInput): Promise<void> {
  const me = await requireUser();
  const db = getDb();

  const games = (input.games || []).map((g) => ({
    p1: Math.max(0, Math.floor(Number(g.p1_score) || 0)),
    p2: Math.max(0, Math.floor(Number(g.p2_score) || 0)),
  }));
  const score1 = games.filter((g) => g.p1 > g.p2).length;
  const score2 = games.filter((g) => g.p2 > g.p1).length;
  const timestamp = isNaN(Date.parse(input.timestamp)) ? new Date().toISOString() : new Date(input.timestamp).toISOString();

  db.transaction(() => {
    const existing = db.prepare("SELECT created_by, tournament_id FROM matches WHERE id = ?").get(input.id) as
      | Pick<MatchRow, "created_by" | "tournament_id">
      | undefined;

    if (existing) {
      if (existing.created_by !== me.id) throw new ForbiddenError("You can only edit your own matches");
      db.prepare(
        "UPDATE matches SET player1_id = ?, player2_id = ?, score1 = ?, score2 = ?, timestamp = ? WHERE id = ?"
      ).run(input.player1_id, input.player2_id, score1, score2, timestamp, input.id);
    } else {
      const tournamentId = input.tournament_id || null;
      if (tournamentId) {
        const t = db.prepare("SELECT created_by FROM tournaments WHERE id = ?").get(tournamentId) as
          | { created_by: string }
          | undefined;
        if (!t || t.created_by !== me.id) throw new ForbiddenError("Only the organizer can add tournament matches");
      }
      db.prepare(
        `INSERT INTO matches (id, player1_id, player2_id, score1, score2, timestamp, created_by, tournament_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(input.id, input.player1_id, input.player2_id, score1, score2, timestamp, me.id, tournamentId);
    }

    db.prepare("DELETE FROM match_games WHERE match_id = ?").run(input.id);
    const insertGame = db.prepare("INSERT INTO match_games (match_id, game_index, p1_score, p2_score) VALUES (?, ?, ?, ?)");
    games.forEach((g, i) => insertGame.run(input.id, i, g.p1, g.p2));
  })();
}

/** Deletes a match (games go with it). Returns false when it does not exist or is not yours. */
export async function deleteMatch(id: string): Promise<boolean> {
  const me = await requireUser();
  const res = getDb().prepare("DELETE FROM matches WHERE id = ? AND created_by = ?").run(id, me.id);
  return res.changes > 0;
}

/** Clears the result of a (tournament) match so it can be played again. */
export async function resetMatch(id: string): Promise<boolean> {
  const me = await requireUser();
  const db = getDb();
  return db.transaction(() => {
    const res = db.prepare("UPDATE matches SET score1 = 0, score2 = 0 WHERE id = ? AND created_by = ?").run(id, me.id);
    if (res.changes === 0) return false;
    db.prepare("DELETE FROM match_games WHERE match_id = ?").run(id);
    return true;
  })();
}

export async function getMyMedalCounts(): Promise<{ gold: number; silver: number; bronze: number }> {
  const me = await requireUser();
  const rows = getDb()
    .prepare("SELECT medal, COUNT(*) AS n FROM tournament_medals WHERE profile_id = ? GROUP BY medal")
    .all(me.id) as { medal: "gold" | "silver" | "bronze"; n: number }[];
  const counts = { gold: 0, silver: 0, bronze: 0 };
  for (const r of rows) counts[r.medal] = r.n;
  return counts;
}
