/**
 * Kopie zapasowe bazy SQLite — ten sam schemat co w WF i Rozlicz Piasta:
 *
 * - `VACUUM INTO` — kopia spójna mimo pracy aplikacji (WAL), sprawdzana `PRAGMA quick_check`;
 * - pliki `<WTS_DATA_DIR>/backups/wts-<rodzaj>-RRRRMMDD-GGMMSS.db` (czas `WTS_TIMEZONE`);
 * - codzienna kopia o `WTS_BACKUP_HOUR` (domyślnie 3:00) oraz kopia przed migracją schematu przy starcie nowej
 *   wersji (nieudana kopia zatrzymuje migrację) i przed resetem danych (scripts/reset-data.mts);
 * - osobna rotacja dla każdego rodzaju — zostaje `WTS_BACKUP_RETENTION` (domyślnie 14) najnowszych.
 *
 * Kopie leżą na tym samym dysku co baza — chronią przed błędem w danych, nie przed utratą serwera.
 *
 * Bez `server-only`: moduł jest ładowany także z `instrumentation.ts` (harmonogram kopii).
 */
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export type BackupKind = "daily" | "pre-migration" | "pre-reset";

const DB_FILE = "wts.db";
const env = (name: string) => process.env[name]?.trim() || undefined;

export const dataDir = () => path.resolve(env("WTS_DATA_DIR") ?? path.join(process.cwd(), "data"));
export const databasePath = () => path.join(dataDir(), DB_FILE);
export const backupDir = () => path.join(dataDir(), "backups");

export const backupSettings = () => ({
  enabled: (env("WTS_BACKUP_ENABLED") ?? "true").toLowerCase() !== "false",
  hour: Number(env("WTS_BACKUP_HOUR") ?? 3),
  retention: Math.max(Number(env("WTS_BACKUP_RETENTION") ?? 14), 1),
  timeZone: env("WTS_TIMEZONE") ?? "Europe/Warsaw",
});

/** Data i godzina w strefie aplikacji: { date: "RRRRMMDD", time: "GGMMSS", hour }. */
function zonedNow(timeZone: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}${parts.month}${parts.day}`,
    time: `${parts.hour}${parts.minute}${parts.second}`,
    hour: Number(parts.hour),
  };
}

/** Kopie danego rodzaju od najnowszej (znacznik w nazwie daje porządek chronologiczny). */
export function listBackups(kind: BackupKind): string[] {
  const prefix = `wts-${kind}-`;
  let names: string[];
  try {
    names = fs.readdirSync(backupDir());
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith(prefix) && n.endsWith(".db"))
    .sort()
    .reverse()
    .map((n) => path.join(backupDir(), n));
}

/**
 * Tworzy, sprawdza i rotuje kopię. `source` — otwarte połączenie z bazą (np. przed migracją); bez niego kopia
 * powstaje przez osobne połączenie z plikiem bazy. Zwraca ścieżkę kopii.
 */
export function createBackup(kind: BackupKind, source?: Database.Database): string {
  const { timeZone, retention } = backupSettings();
  const { date, time } = zonedNow(timeZone);
  fs.mkdirSync(backupDir(), { recursive: true });
  const target = path.join(backupDir(), `wts-${kind}-${date}-${time}.db`);
  const partial = `${target}.partial`;
  fs.rmSync(partial, { force: true });

  const db = source ?? new Database(databasePath(), { fileMustExist: true });
  try {
    db.prepare("VACUUM INTO ?").run(partial);
  } finally {
    if (!source) db.close();
  }

  const check = new Database(partial, { readonly: true });
  let result: unknown;
  try {
    result = check.pragma("quick_check", { simple: true });
  } finally {
    check.close();
  }
  if (result !== "ok") {
    fs.rmSync(partial, { force: true });
    throw new Error(`Kopia ${path.basename(target)} nie przeszła quick_check: ${result}`);
  }
  fs.renameSync(partial, target);
  console.log(`[backup] Utworzono kopię bazy ${path.basename(target)} (${fs.statSync(target).size} B)`);

  for (const old of listBackups(kind).slice(retention)) {
    fs.rmSync(old, { force: true });
    console.log(`[backup] Usunięto starą kopię ${path.basename(old)}`);
  }
  return target;
}

const globalForBackup = globalThis as unknown as { __wtsBackupTimer?: NodeJS.Timeout };

/**
 * Codzienna kopia o `WTS_BACKUP_HOUR` w strefie `WTS_TIMEZONE`. Sprawdzenie co minutę (odporne na zmianę czasu);
 * kopia z bieżącego dnia na dysku = dziś już zrobiona, więc restart aplikacji nie tworzy drugiej.
 * Błąd jest logowany i nie zatrzymuje aplikacji.
 */
export function startBackupSchedule() {
  const settings = backupSettings();
  if (!settings.enabled || globalForBackup.__wtsBackupTimer) return;

  const tick = () => {
    const now = zonedNow(settings.timeZone);
    if (now.hour !== settings.hour || !fs.existsSync(databasePath())) return;
    const doneToday = listBackups("daily").some((f) => path.basename(f).startsWith(`wts-daily-${now.date}-`));
    if (doneToday) return;
    try {
      createBackup("daily");
    } catch (err) {
      console.error("[backup] Codzienna kopia bazy nie powiodła się:", err);
    }
  };
  globalForBackup.__wtsBackupTimer = setInterval(tick, 60_000);
  globalForBackup.__wtsBackupTimer.unref();
  console.log(
    `[backup] Kopie bazy codziennie o ${settings.hour}:00 (${settings.timeZone}), ` +
      `zostaje ${settings.retention} najnowszych w ${backupDir()}`,
  );
}
