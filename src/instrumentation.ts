/**
 * Serverstart: Löschjob für temporäre Standortdaten (alle 30 s). Läuft
 * unabhängig davon, ob ein Benutzer die Anwendung geöffnet hat.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.GT_DISABLE_JOBS === "1") return;
  const g = globalThis as unknown as { __gtJob?: NodeJS.Timeout };
  if (g.__gtJob) return;
  const { purgeExpired } = await import("@/lib/gt/server/location");
  const run = () =>
    purgeExpired().catch((e: unknown) => {
      console.error("[gt] Löschjob fehlgeschlagen", e instanceof Error ? e.name : "");
    });
  g.__gtJob = setInterval(run, 30_000);
  void run();
}
