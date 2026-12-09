import "server-only";
import { getDb } from "@/lib/db";

export type ProfileRow = {
  id: string;
  nickname: string;
  avatar_url: string | null;
  type: "real" | "virtual";
  owner_id: string | null;
  created_at: string;
};

export type MatchGameRow = {
  match_id: string;
  game_index: number;
  p1_score: number;
  p2_score: number;
};

export type MatchRow = {
  id: string;
  player1_id: string;
  player2_id: string;
  score1: number;
  score2: number;
  timestamp: string;
  created_at: string;
  created_by: string | null;
  tournament_id: string | null;
};

export type HydratedMatch = MatchRow & {
  player1: ProfileRow | null;
  player2: ProfileRow | null;
  match_games: MatchGameRow[];
};

export type TournamentRow = {
  id: string;
  created_by: string;
  name: string;
  status: "active" | "finished";
  created_at: string;
};

const placeholders = (n: number) => Array(n).fill("?").join(",");

export function profilesByIds(ids: string[]): Map<string, ProfileRow> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = getDb()
    .prepare(`SELECT * FROM profiles WHERE id IN (${placeholders(unique.length)})`)
    .all(...unique) as ProfileRow[];
  return new Map(rows.map((r) => [r.id, r]));
}

/** Adds player1 / player2 profiles and ordered match_games, like the former PostgREST embeds. */
export function hydrateMatches(rows: MatchRow[]): HydratedMatch[] {
  if (rows.length === 0) return [];
  const profiles = profilesByIds(rows.flatMap((m) => [m.player1_id, m.player2_id]));

  const games = getDb()
    .prepare(
      `SELECT * FROM match_games WHERE match_id IN (${placeholders(rows.length)}) ORDER BY match_id, game_index`
    )
    .all(...rows.map((m) => m.id)) as MatchGameRow[];
  const gamesByMatch = new Map<string, MatchGameRow[]>();
  for (const g of games) {
    const list = gamesByMatch.get(g.match_id) ?? [];
    list.push(g);
    gamesByMatch.set(g.match_id, list);
  }

  return rows.map((m) => ({
    ...m,
    player1: profiles.get(m.player1_id) ?? null,
    player2: profiles.get(m.player2_id) ?? null,
    match_games: gamesByMatch.get(m.id) ?? [],
  }));
}

export class ForbiddenError extends Error {
  constructor(message = "Forbidden") {
    super(message);
  }
}
