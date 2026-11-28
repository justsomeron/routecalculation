/**
 * Zeitzonen-Hilfen ohne Zusatzbibliothek (Intl). Alle Zeitpunkte werden
 * intern als UTC gespeichert; die Zone des Meldenden wird zusätzlich
 * mitgeführt, damit Ortszeit und MOC-Zeit (Europe/Berlin) unterscheidbar sind.
 */

export const MOC_TZ = "Europe/Berlin";

function partsIn(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const o: Record<string, number> = {};
  for (const p of f.formatToParts(new Date(ms))) if (p.type !== "literal") o[p.type] = Number(p.value);
  return o as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Offset (ms) der Zone zum Zeitpunkt ms: lokale Wandzeit − UTC. */
export function tzOffsetMs(ms: number, tz: string): number {
  const p = partsIn(ms, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * Wandzeit in einer Zone → UTC. Bei nicht existierender Zeit (Sommerzeit-
 * Lücke) wird nach vorn verschoben, bei doppelter Zeit (Winterzeit) die
 * frühere Variante gewählt; beides wird über `ambiguous`/`gap` gemeldet.
 */
export function zonedToUtc(y: number, mo: number, d: number, h: number, mi: number, tz: string): { ms: number; gap: boolean; ambiguous: boolean } {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const o1 = tzOffsetMs(guess - 12 * 3600_000, tz);
  const o2 = tzOffsetMs(guess + 12 * 3600_000, tz);
  const c1 = guess - o1;
  const c2 = guess - o2;
  const ok = (c: number) => {
    const p = partsIn(c, tz);
    return p.hour === h && p.minute === mi && p.day === d;
  };
  const v1 = ok(c1);
  const v2 = ok(c2);
  if (v1 && v2 && c1 !== c2) return { ms: Math.min(c1, c2), gap: false, ambiguous: true };
  if (v1) return { ms: c1, gap: false, ambiguous: false };
  if (v2) return { ms: c2, gap: false, ambiguous: false };
  return { ms: Math.max(c1, c2), gap: true, ambiguous: false };
}

/** Kalenderdatum (y, m, d) in einer Zone zum Zeitpunkt ms. */
export function dateIn(ms: number, tz: string) {
  const p = partsIn(ms, tz);
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute };
}

/**
 * „HH:MM“ einer Uhrzeit-Angabe auf einen konkreten Zeitpunkt auflösen.
 *  - mode "future" (ETA, Weiterfahrt): nächstes Vorkommen ab jetzt (ggf. Folgetag)
 *  - mode "past" (Ereigniszeit): letztes Vorkommen bis jetzt (+10 min Toleranz)
 * dayOffset erzwingt einen Tag relativ zu heute („morgen“ = 1).
 */
export function resolveClockTime(h: number, mi: number, nowMs: number, tz: string, mode: "future" | "past", dayOffset?: number): number {
  const today = dateIn(nowMs, tz);
  const at = (off: number) => {
    const base = new Date(Date.UTC(today.y, today.m - 1, today.d + off));
    return zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), h, mi, tz).ms;
  };
  if (dayOffset !== undefined) return at(dayOffset);
  const t0 = at(0);
  if (mode === "future") return t0 >= nowMs - 5 * 60_000 ? t0 : at(1);
  return t0 <= nowMs + 10 * 60_000 ? t0 : at(-1);
}

const DE = (tz: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("de-DE", { timeZone: tz, ...opts });

export function fmtTime(iso: string | number, tz = MOC_TZ) {
  return DE(tz, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

export function fmtDateTime(iso: string | number, tz = MOC_TZ) {
  return DE(tz, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

/** „heute, 14:35“ / „gestern, 19:35“ / „morgen, 07:30“ / „27.11.2026, 10:00“ */
export function fmtRelativeDay(iso: string | number, nowMs: number, tz = MOC_TZ) {
  const a = dateIn(new Date(iso).getTime(), tz);
  const n = dateIn(nowMs, tz);
  const diff = Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(n.y, n.m - 1, n.d)) / 86_400_000);
  const time = fmtTime(iso, tz);
  if (diff === 0) return `heute, ${time}`;
  if (diff === -1) return `gestern, ${time}`;
  if (diff === 1) return `morgen, ${time}`;
  return fmtDateTime(iso, tz);
}

export function fmtDuration(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h} h ${String(m % 60).padStart(2, "0")} min`;
  return `${Math.floor(h / 24)} d ${h % 24} h`;
}

/** Zone als lesbarer Zusatz, z. B. „Ortszeit Lissabon (UTC+0)“. */
export function fmtZone(tz: string, ms: number) {
  const off = tzOffsetMs(ms, tz) / 3600_000;
  const sign = off >= 0 ? "+" : "−";
  const abs = Math.abs(off);
  const city = tz.split("/").pop()?.replace(/_/g, " ") ?? tz;
  return `${city} (UTC${sign}${Number.isInteger(abs) ? abs : abs.toFixed(1)})`;
}
