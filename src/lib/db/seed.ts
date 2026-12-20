/**
 * Domyślny użytkownik aplikacji (APP_CONFIG.author — Marcin, marcin@softem.pl): tworzony przy otwarciu bazy,
 * gdy go nie ma (nowa baza, reset danych przez scripts/reset-data.mts), i pokazywany jako autor w Ustawienia →
 * O aplikacji.
 *
 * Hasło: z WTS_AUTHOR_PASSWORD (tylko przy tworzeniu konta — istniejącego nie zmienia). Bez tej zmiennej konto
 * nie ma hasła; ustawia się je przez „Nie pamiętam hasła” (kod wysyłany e-mailem).
 *
 * Bez `server-only` i aliasu `@/` — moduł importuje też skrypt resetu uruchamiany przez node.
 */
import type Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { APP_CONFIG } from "../config.ts";

/** Hash, którego bcrypt nie dopasuje do żadnego hasła (logowanie sprawdza prefiks „$2”). */
const NO_PASSWORD = "!";

export function ensureDefaultUser(db: Database.Database, password = process.env.WTS_AUTHOR_PASSWORD?.trim()): string {
  const { email, nickname } = APP_CONFIG.author;
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as { id: string } | undefined;
  const id = existing?.id ?? crypto.randomUUID();

  db.transaction(() => {
    if (!existing) {
      const hash = password ? bcrypt.hashSync(password, 10) : NO_PASSWORD;
      db.prepare(
        "INSERT INTO users (id, email, password_hash, email_verified_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
      ).run(id, email, hash);
      console.log(
        `[seed] Utworzono domyślnego użytkownika ${email}` +
          (password ? "" : " bez hasła (ustaw WTS_AUTHOR_PASSWORD albo użyj „Nie pamiętam hasła”)"),
      );
    }
    if (!db.prepare("SELECT 1 FROM profiles WHERE id = ?").get(id)) {
      db.prepare("INSERT INTO profiles (id, nickname, avatar_url, type) VALUES (?, ?, ?, 'real')").run(
        id,
        nickname,
        APP_CONFIG.avatars.generateUrl(id),
      );
    }
  })();
  return id;
}
