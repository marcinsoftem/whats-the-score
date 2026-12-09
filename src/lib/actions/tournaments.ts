"use server";

import crypto from "node:crypto";
import { getDb, nowIso } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import {
  ForbiddenError,
  hydrateMatches,
  profilesByIds,
  type HydratedMatch,
  type MatchRow,
  type ProfileRow,
  type TournamentRow,
} from "./common";

type ParticipantEmbed = {
  profile_id: string;
  profiles: Pick<ProfileRow, "id" | "nickname" | "avatar_url"> | null;
};
export type TournamentListItem = TournamentRow & { tournament_participants: ParticipantEmbed[] };

export type MedalRow = {
  id: string;
  tournament_id: string;
  profile_id: string;
  medal: "gold" | "silver" | "bronze";
  profile: ProfileRow | null;
};

function assertOrganizer(tournamentId: string, userId: string): TournamentRow {
  const t = getDb().prepare("SELECT * FROM tournaments WHERE id = ?").get(tournamentId) as TournamentRow | undefined;
  if (!t || t.created_by !== userId) throw new ForbiddenError("Only the organizer can change this tournament");
  return t;
}

function withParticipants(tournaments: TournamentRow[]): TournamentListItem[] {
  if (tournaments.length === 0) return [];
  const db = getDb();
  const parts = db
    .prepare(
      `SELECT tournament_id, profile_id FROM tournament_participants
        WHERE tournament_id IN (${tournaments.map(() => "?").join(",")})`
    )
    .all(...tournaments.map((t) => t.id)) as { tournament_id: string; profile_id: string }[];
  const profiles = profilesByIds(parts.map((p) => p.profile_id));

  return tournaments.map((t) => ({
    ...t,
    tournament_participants: parts
      .filter((p) => p.tournament_id === t.id)
      .map((p) => {
        const prof = profiles.get(p.profile_id);
        return {
          profile_id: p.profile_id,
          profiles: prof ? { id: prof.id, nickname: prof.nickname, avatar_url: prof.avatar_url } : null,
        };
      }),
  }));
}

/** Creates a tournament with its participants and a full round-robin schedule. */
export async function createTournament(name: string, participantIds: string[]): Promise<string> {
  const me = await requireUser();
  const ids = [me.id, ...participantIds].filter((id, i, arr) => id && arr.indexOf(id) === i);
  if (ids.length < 2) throw new Error("A tournament needs at least two players");

  const db = getDb();
  const tournamentId = crypto.randomUUID();
  const now = nowIso();

  db.transaction(() => {
    db.prepare("INSERT INTO tournaments (id, created_by, name, status, created_at) VALUES (?, ?, ?, 'active', ?)").run(
      tournamentId,
      me.id,
      String(name || "").trim() || "Tournament",
      now
    );
    const addParticipant = db.prepare("INSERT INTO tournament_participants (tournament_id, profile_id) VALUES (?, ?)");
    ids.forEach((pid) => addParticipant.run(tournamentId, pid));

    const addMatch = db.prepare(
      `INSERT INTO matches (id, player1_id, player2_id, score1, score2, timestamp, created_at, created_by, tournament_id)
       VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?)`
    );
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        addMatch.run(crypto.randomUUID(), ids[i], ids[j], now, now, me.id, tournamentId);
      }
    }
  })();

  return tournamentId;
}

/**
 * Tournaments of the current user, newest first.
 * - activeOnly: only running tournaments organized by the user (home screen)
 * - otherwise: tournaments the user organized or takes part in
 */
export async function listMyTournaments(options: { activeOnly?: boolean } = {}): Promise<TournamentListItem[]> {
  const me = await requireUser();
  const db = getDb();
  const rows = options.activeOnly
    ? (db
        .prepare("SELECT * FROM tournaments WHERE created_by = ? AND status = 'active' ORDER BY created_at DESC")
        .all(me.id) as TournamentRow[])
    : (db
        .prepare(
          `SELECT * FROM tournaments
            WHERE created_by = ?
               OR id IN (SELECT tournament_id FROM tournament_participants WHERE profile_id = ?)
            ORDER BY created_at DESC`
        )
        .all(me.id, me.id) as TournamentRow[]);
  return withParticipants(rows);
}

export async function getTournament(id: string): Promise<{
  tournament: TournamentRow;
  participants: ProfileRow[];
  matches: HydratedMatch[];
  medals: MedalRow[];
} | null> {
  await requireUser();
  const db = getDb();
  const tournament = db.prepare("SELECT * FROM tournaments WHERE id = ?").get(id) as TournamentRow | undefined;
  if (!tournament) return null;

  const partIds = (
    db.prepare("SELECT profile_id FROM tournament_participants WHERE tournament_id = ? ORDER BY rowid").all(id) as {
      profile_id: string;
    }[]
  ).map((p) => p.profile_id);
  const profiles = profilesByIds(partIds);
  const participants = partIds.map((pid) => profiles.get(pid)).filter(Boolean) as ProfileRow[];

  const matchRows = db
    .prepare("SELECT * FROM matches WHERE tournament_id = ? ORDER BY created_at ASC, rowid ASC")
    .all(id) as MatchRow[];

  const medalRows = db.prepare("SELECT * FROM tournament_medals WHERE tournament_id = ?").all(id) as Omit<
    MedalRow,
    "profile"
  >[];
  const medalProfiles = profilesByIds(medalRows.map((m) => m.profile_id));

  return {
    tournament,
    participants,
    matches: hydrateMatches(matchRows),
    medals: medalRows.map((m) => ({ ...m, profile: medalProfiles.get(m.profile_id) ?? null })),
  };
}

/** Marks a tournament as finished and stores the podium (replaces previous medals). */
export async function finishTournament(
  id: string,
  podium: { profile_id: string; medal: "gold" | "silver" | "bronze" }[]
): Promise<MedalRow[]> {
  const me = await requireUser();
  assertOrganizer(id, me.id);
  const db = getDb();

  db.transaction(() => {
    db.prepare("DELETE FROM tournament_medals WHERE tournament_id = ?").run(id);
    const add = db.prepare("INSERT INTO tournament_medals (id, tournament_id, profile_id, medal) VALUES (?, ?, ?, ?)");
    for (const m of podium.slice(0, 3)) {
      if (!["gold", "silver", "bronze"].includes(m.medal)) continue;
      add.run(crypto.randomUUID(), id, m.profile_id, m.medal);
    }
    db.prepare("UPDATE tournaments SET status = 'finished' WHERE id = ?").run(id);
  })();

  return (await getTournament(id))?.medals ?? [];
}

export async function reopenTournament(id: string): Promise<void> {
  const me = await requireUser();
  assertOrganizer(id, me.id);
  getDb().prepare("UPDATE tournaments SET status = 'active' WHERE id = ?").run(id);
}

/** Deletes a tournament together with all its matches. */
export async function deleteTournament(id: string): Promise<void> {
  const me = await requireUser();
  assertOrganizer(id, me.id);
  const db = getDb();
  db.transaction(() => {
    db.prepare("DELETE FROM matches WHERE tournament_id = ?").run(id);
    db.prepare("DELETE FROM tournaments WHERE id = ?").run(id);
  })();
}
