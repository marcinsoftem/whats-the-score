/**
 * Reset danych aplikacji: usuwa wszystkie konta, graczy, mecze, turnieje i sesje, po czym tworzy domyślnego
 * użytkownika (APP_CONFIG.author — src/lib/db/seed.ts, hasło z WTS_AUTHOR_PASSWORD). Przed resetem robi kopię
 * bazy backups/wts-pre-reset-*.db — z niej można wrócić (deploy/README.md, rozdz. 6).
 *
 *   npm run db:reset                                          # lokalnie (WTS_DATA_DIR, domyślnie ./data)
 *   docker exec -it whats-the-score node scripts/reset-data.mts   # na serwerze, w działającym kontenerze
 *
 * Aplikacja może działać w trakcie — wszyscy zostają wylogowani. Flaga --yes pomija pytanie o potwierdzenie.
 * Uruchamiany przez node >= 22.18 (wbudowane usuwanie typów TypeScript).
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import readline from "node:readline/promises";
import { createBackup, databasePath } from "../src/lib/db/backup.ts";
import { MIGRATIONS } from "../src/lib/db/migrations.ts";
import { ensureDefaultUser } from "../src/lib/db/seed.ts";
import { APP_CONFIG } from "../src/lib/config.ts";

const file = databasePath();
if (!fs.existsSync(file)) {
  console.log(`Brak bazy ${file} — nie ma czego resetować (aplikacja utworzy ją z domyślnym użytkownikiem).`);
  process.exit(0);
}

const db = new Database(file);
db.pragma("busy_timeout = 5000");
const version = db.pragma("user_version", { simple: true }) as number;
if (version !== MIGRATIONS.length) {
  console.error(
    `Schemat bazy (wersja ${version}) nie zgadza się z kodem (${MIGRATIONS.length}) — uruchom najpierw aplikację ` +
      "w tej wersji, żeby wykonała migracje.",
  );
  process.exit(1);
}

const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
console.log(`Baza: ${file}`);
console.log(
  `Zostaną usunięte: ${count("users")} kont, ${count("profiles")} profili, ${count("matches")} meczów, ` +
    `${count("tournaments")} turniejów. Zostanie tylko ${APP_CONFIG.author.nickname} (${APP_CONFIG.author.email}).`,
);

if (!process.argv.includes("--yes")) {
  if (!process.stdin.isTTY) {
    console.error("Brak terminala do potwierdzenia — uruchom z -it (docker exec -it …) albo dodaj --yes.");
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("Wpisz RESET, aby potwierdzić: ");
  rl.close();
  if (answer.trim() !== "RESET") {
    console.log("Przerwano — dane bez zmian.");
    process.exit(1);
  }
}

const backup = createBackup("pre-reset", db);

// Wszystkie tabele z danymi (także dodane w przyszłych migracjach); klucze obce wyłączone na czas czyszczenia,
// więc kolejność nie ma znaczenia — na końcu spójność sprawdza foreign_key_check.
const tables = (
  db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as {
    name: string;
  }[]
).map((t) => t.name);

db.pragma("foreign_keys = OFF");
db.transaction(() => {
  for (const table of tables) db.prepare(`DELETE FROM "${table}"`).run();
})();
db.pragma("foreign_keys = ON");

ensureDefaultUser(db);
const problems = db.pragma("foreign_key_check") as unknown[];
if (problems.length) throw new Error(`Niespójne klucze obce po resecie: ${JSON.stringify(problems)}`);
db.close();

console.log(`Gotowe. Kopia sprzed resetu: ${backup}`);
if (!process.env.WTS_AUTHOR_PASSWORD?.trim()) {
  console.log(`${APP_CONFIG.author.email} nie ma hasła — ustaw je przez „Nie pamiętam hasła” na ekranie logowania.`);
}
