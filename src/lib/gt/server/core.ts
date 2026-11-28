import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { DEFAULT_THRESHOLDS, type WarningThresholds } from "@/lib/gt/domain/warnings";
import { DEFAULT_LOCATION_SETTINGS, clampLocationSettings, type LocationSettings } from "@/lib/gt/domain/locationPolicy";

// ---------------------------------------------------------------- Tokens
export function newToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}
export function hashToken(raw: string) {
  return createHash("sha256").update(raw, "utf8").digest("hex");
}
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export function sha256Json(v: unknown) {
  return createHash("sha256").update(JSON.stringify(v)).digest("hex");
}

// ---------------------------------------------------------------- Bus
/**
 * Prozessinterner Ereignisbus für Echtzeit-Updates (SSE). Für den
 * Ein-Instanz-Betrieb (docker-compose) ausreichend; bei mehreren Instanzen
 * durch PostgreSQL LISTEN/NOTIFY ersetzen (siehe ARCHITEKTUR.md).
 * Inhalt: nur IDs und Art der Änderung – Daten holt der Client nach.
 */
export type BusMessage =
  | { kind: "transport"; transportId: string; reason: string }
  | { kind: "ack"; transportId: string; eventIds: string[] }
  | { kind: "emergency"; transportId: string; eventId: string }
  | { kind: "message"; transportId: string; eventId: string };

type Listener = (m: BusMessage) => void;
const g = globalThis as unknown as { __gtBus?: Set<Listener> };
const listeners = (g.__gtBus ??= new Set<Listener>());

export function publish(m: BusMessage) {
  for (const l of listeners) {
    try {
      l(m);
    } catch {
      /* ein fehlerhafter Listener darf andere nicht blockieren */
    }
  }
}
export function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// ---------------------------------------------------------------- Settings
export interface GtSettingsResolved {
  popupSeconds: number;
  thresholds: WarningThresholds;
  location: LocationSettings;
  externalChannelsEnabled: boolean;
  patientDocsUrl: string | null;
}

export async function getSettings(): Promise<GtSettingsResolved> {
  const row = await prisma.gtSettings.findUnique({ where: { id: 1 } });
  return {
    popupSeconds: row?.popupSeconds ?? 60,
    thresholds: { ...DEFAULT_THRESHOLDS, ...((row?.thresholds as object) ?? {}) },
    location: clampLocationSettings({ ...DEFAULT_LOCATION_SETTINGS, ...((row?.location as object) ?? {}) }),
    externalChannelsEnabled: row?.externalChannelsEnabled ?? false,
    patientDocsUrl: row?.patientDocsUrl ?? process.env.PATIENTENDOKU_URL ?? null,
  };
}

// ---------------------------------------------------------------- Audit
export async function audit(entry: { actorUserId?: string | null; actorLabel: string; action: string; objectType?: string; objectId?: string; detail?: Record<string, unknown> }) {
  await prisma.gtAudit.create({
    data: {
      actorUserId: entry.actorUserId ?? null,
      actorLabel: entry.actorLabel,
      action: entry.action,
      objectType: entry.objectType,
      objectId: entry.objectId,
      detail: (entry.detail ?? {}) as object,
    },
  });
}

// ---------------------------------------------------------------- Rate limit
const buckets: Map<string, number[]> = ((globalThis as unknown as { __gtRl?: Map<string, number[]> }).__gtRl ??= new Map());
/** Einfaches Sliding-Window-Limit (prozessintern). true = erlaubt. */
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const arr = (buckets.get(key) ?? []).filter((t: number) => now - t < windowMs);
  if (arr.length >= max) {
    buckets.set(key, arr);
    return false;
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 50_000) buckets.clear();
  return true;
}

export function clientIp(req: Request) {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
}

/** Fehler mit für Anwender verständlicher Meldung. */
export class GtError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export function errorResponse(e: unknown) {
  if (e instanceof GtError) return Response.json({ error: e.message }, { status: e.status });
  // Bewusst keine Meldungstexte loggen (können Eingabewerte enthalten) – nur Typ/Code
  const code = (e as { code?: string })?.code;
  console.error("[gt] Fehler", e instanceof Error ? e.name : typeof e, code ?? "");
  return Response.json({ error: "Interner Fehler – bitte erneut versuchen" }, { status: 500 });
}
