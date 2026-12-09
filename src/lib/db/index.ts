import "server-only";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { MIGRATIONS } from "./migrations";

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
  return db;
}

export function migrate(db: DB) {
  const current = db.pragma("user_version", { simple: true }) as number;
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
    const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "wts.db");
    globalForDb.__wtsDb = openDatabase(file);
  }
  return globalForDb.__wtsDb;
}

export const nowIso = () => new Date().toISOString();
