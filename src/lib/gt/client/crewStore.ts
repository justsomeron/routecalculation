"use client";
/**
 * Gerätespeicher der Transportpartner-App (ohne Registrierung).
 *
 *  - Zugänge: je Transport ein Bearer-Token (nur für diesen Transport gültig)
 *  - Outbox: noch nicht bestätigte Meldungen mit ursprünglicher Ereigniszeit;
 *    Übertragung idempotent über die Ereignis-ID → keine Dubletten
 *  - Standortdaten werden NIE gespeichert oder nachträglich übertragen
 *
 * Bestätigte Einträge werden aus der Outbox entfernt (Datenminimierung auf
 * dem Gerät). Speicher: localStorage (Restrisiko siehe SICHERHEITSKONZEPT.md).
 */
import { validateEvent, type EventType } from "@/lib/gt/domain/events";

export interface CrewAccess {
  transportId: string;
  token: string;
  reference?: string;
  caseId?: string;
  organizationName?: string;
  addedAt: string;
}

export type OutboxState = "pending" | "sending" | "confirmed" | "rejected";
export interface OutboxItem {
  event: { id: string; type: EventType; occurredAt: string; occurredTz?: string; submittedAt?: string; payload: unknown };
  state: OutboxState;
  error?: string;
  queuedAt: string;
  confirmedAt?: string;
  attempts: number;
}

const K_ACCESS = "gt.crew.access.v1";
const kOutbox = (id: string) => `gt.crew.outbox.v1.${id}`;
const kCache = (id: string) => `gt.crew.cache.v1.${id}`;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export function storageAvailable() {
  try {
    localStorage.setItem("gt.probe", "1");
    localStorage.removeItem("gt.probe");
    return true;
  } catch {
    return false;
  }
}

export function listAccess(): CrewAccess[] {
  return read<CrewAccess[]>(K_ACCESS, []);
}
export function getAccess(transportId: string) {
  return listAccess().find((a) => a.transportId === transportId) ?? null;
}
export function saveAccess(a: CrewAccess) {
  const list = listAccess().filter((x) => x.transportId !== a.transportId);
  write(K_ACCESS, [a, ...list].slice(0, 30));
}
export function updateAccessMeta(transportId: string, meta: Partial<CrewAccess>) {
  write(K_ACCESS, listAccess().map((a) => (a.transportId === transportId ? { ...a, ...meta } : a)));
}
export function removeAccess(transportId: string) {
  write(K_ACCESS, listAccess().filter((a) => a.transportId !== transportId));
  try {
    localStorage.removeItem(kOutbox(transportId));
    localStorage.removeItem(kCache(transportId));
  } catch {}
}

export function getOutbox(transportId: string): OutboxItem[] {
  return read<OutboxItem[]>(kOutbox(transportId), []);
}
function setOutbox(transportId: string, items: OutboxItem[]) {
  // bestätigte Einträge nur kurz für die Anzeige behalten
  const cutoff = Date.now() - 2 * 60_000;
  write(kOutbox(transportId), items.filter((i) => i.state !== "confirmed" || Date.parse(i.confirmedAt ?? i.queuedAt) > cutoff));
}

export function cacheDto(transportId: string, dto: unknown) {
  write(kCache(transportId), { at: new Date().toISOString(), dto });
}
export function cachedDto<T>(transportId: string): { at: string; dto: T } | null {
  return read<{ at: string; dto: T } | null>(kCache(transportId), null);
}

export function deviceTz() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

/** Ereignis prüfen (gleiche Regeln wie Server) und in die Outbox legen. */
export function enqueue(transportId: string, type: EventType, payload: unknown, occurredAt?: Date): { ok: true; id: string } | { ok: false; error: string } {
  const occ = (occurredAt ?? new Date()).toISOString();
  const v = validateEvent({ type, payload, occurredAt: occ }, "CREW", Date.now());
  if (!v.ok) return v;
  const id = crypto.randomUUID();
  const item: OutboxItem = { event: { id, type, occurredAt: occ, occurredTz: deviceTz(), payload: v.payload }, state: "pending", queuedAt: new Date().toISOString(), attempts: 0 };
  setOutbox(transportId, [...getOutbox(transportId), item]);
  return { ok: true, id };
}

export function discard(transportId: string, eventId: string) {
  setOutbox(transportId, getOutbox(transportId).filter((i) => i.event.id !== eventId));
}

let flushing = new Set<string>();

/** Ausstehende Meldungen übertragen. Nur vom Server ausdrücklich bestätigte gelten als eingegangen. */
export async function flush(transportId: string): Promise<{ sent: number; failed: boolean }> {
  const access = getAccess(transportId);
  if (!access || flushing.has(transportId)) return { sent: 0, failed: false };
  const items = getOutbox(transportId);
  const pending = items.filter((i) => i.state === "pending" || i.state === "sending");
  if (!pending.length) return { sent: 0, failed: false };
  flushing.add(transportId);
  try {
    const now = new Date().toISOString();
    setOutbox(transportId, items.map((i) => (pending.includes(i) ? { ...i, state: "sending", attempts: i.attempts + 1 } : i)));
    const res = await fetch(`/api/gt/crew/transports/${transportId}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${access.token}` },
      body: JSON.stringify({ events: pending.map((p) => ({ ...p.event, submittedAt: now })) }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      setOutbox(transportId, getOutbox(transportId).map((i) => (i.state === "sending" ? { ...i, state: res.status === 401 ? "rejected" : "pending", error: err.error ?? `Übertragung fehlgeschlagen (${res.status})` } : i)));
      return { sent: 0, failed: true };
    }
    const body = (await res.json()) as { results: { id: string; result: string; error?: string }[] };
    const byId = new Map(body.results.map((r) => [r.id, r]));
    setOutbox(
      transportId,
      getOutbox(transportId).map((i) => {
        const r = byId.get(i.event.id);
        if (!r) return i.state === "sending" ? { ...i, state: "pending" } : i;
        return r.result === "rejected" ? { ...i, state: "rejected", error: r.error } : { ...i, state: "confirmed", confirmedAt: new Date().toISOString(), error: undefined };
      }),
    );
    return { sent: body.results.length, failed: false };
  } catch {
    setOutbox(transportId, getOutbox(transportId).map((i) => (i.state === "sending" ? { ...i, state: "pending", error: "Keine Verbindung – wird automatisch erneut gesendet" } : i)));
    return { sent: 0, failed: true };
  } finally {
    flushing.delete(transportId);
  }
}

export async function crewFetch(transportId: string, path: string, init?: RequestInit) {
  const access = getAccess(transportId);
  if (!access) throw new Error("Kein Zugang auf diesem Gerät");
  const res = await fetch(`/api/gt/crew/transports/${transportId}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${access.token}`, ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((body as { error?: string }).error ?? "Fehler"), { status: res.status });
  return body;
}

// Test-/Entwicklungszweck: Zustand zurücksetzen
export function _resetFlushing() {
  flushing = new Set();
}
