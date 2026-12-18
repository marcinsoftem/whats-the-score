/** Start serwera Next.js — harmonogram codziennych kopii bazy (src/lib/db/backup.ts). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startBackupSchedule } = await import("./lib/db/backup");
    startBackupSchedule();
  }
}
