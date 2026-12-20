import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { createBackup, databasePath } from "./backup";
import { MIGRATIONS } from "./migrations";
import { ensureDefaultUser } from "./seed";

type DB = Database.Database;

const globalForDb = globalThis as unknown as { __wtsDb?: DB };

export function openDatabase(file: string): DB {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  ensureDefaultUser(db);
  return db;
}

export function migrate(db: DB) {
  const current = db.pragma("user_version", { simple: true }) as number;
  // Nowa wersja ze zmianą schematu na bazie z danymi — kopia przed migracją (jak w Rozlicz Piasta). Wyjątek
  // przerywa otwarcie bazy, więc migracja się nie wykona, a /api/health zgłosi błąd.
  if (current > 0 && current < MIGRATIONS.length) {
    console.log(`[backup] Oczekujące migracje schematu (${current} → ${MIGRATIONS.length}) — kopia bazy przed migracją`);
    createBackup("pre-migration", db);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}

/** Lazily opened singleton connection (survives dev hot reloads). */
export function getDb(): DB {
  if (!globalForDb.__wtsDb) {
    globalForDb.__wtsDb = openDatabase(databasePath());
  }
  return globalForDb.__wtsDb;
}

export const nowIso = () => new Date().toISOString();
