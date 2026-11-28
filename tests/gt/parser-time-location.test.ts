import { describe, expect, it } from "vitest";
import { parseTextMessage } from "@/lib/gt/domain/messageParser";
import { resolveClockTime, zonedToUtc, fmtRelativeDay } from "@/lib/gt/domain/time";
import { canRequestOnce, canShareLive, DEFAULT_LOCATION_SETTINGS, clampLocationSettings, liveFreshness } from "@/lib/gt/domain/locationPolicy";
import { reduce } from "@/lib/gt/domain/reducer";
import { created, ev } from "./helpers";

const TZ = "Europe/Berlin";
const NOW = Date.parse("2026-11-20T13:30:00Z"); // 14:30 Berlin (UTC+1)

describe("Zeitzonen", () => {
  it("Wandzeit Berlin → UTC (Winter/Sommer)", () => {
    expect(new Date(zonedToUtc(2026, 11, 20, 14, 30, TZ).ms).toISOString()).toBe("2026-11-20T13:30:00.000Z");
    expect(new Date(zonedToUtc(2026, 7, 1, 14, 30, TZ).ms).toISOString()).toBe("2026-07-01T12:30:00.000Z");
  });
  it("Sommerzeit-Lücke und doppelte Stunde werden erkannt", () => {
    expect(zonedToUtc(2026, 3, 29, 2, 30, TZ).gap).toBe(true);
    expect(zonedToUtc(2026, 10, 25, 2, 30, TZ).ambiguous).toBe(true);
  });
  it("ETA nach Mitternacht liegt am Folgetag", () => {
    const late = Date.parse("2026-11-20T22:50:00Z"); // 23:50 Berlin
    expect(new Date(resolveClockTime(0, 40, late, TZ, "future")).toISOString()).toBe("2026-11-20T23:40:00.000Z");
  });
  it("Ereigniszeit kurz nach Mitternacht für 23:55 = gestern", () => {
    const now = Date.parse("2026-11-20T23:10:00Z"); // 00:10 Berlin am 21.
    expect(new Date(resolveClockTime(23, 55, now, TZ, "past")).toISOString()).toBe("2026-11-20T22:55:00.000Z");
  });
  it("andere Zone (Lissabon)", () => {
    expect(new Date(zonedToUtc(2026, 11, 20, 14, 30, "Europe/Lisbon").ms).toISOString()).toBe("2026-11-20T14:30:00.000Z");
  });
  it("relative Tagesangabe", () => {
    expect(fmtRelativeDay("2026-11-19T18:35:00Z", NOW)).toBe("gestern, 19:35");
  });
});

describe("Textmeldungen (E-Mail/SMS)", () => {
  it("initiale Anmeldung", () => {
    const p = parseTextMessage("Fall: DRK-2026-12345\nVerband: DRK KV Musterstadt\nFahrzeug: RTW 01\nTelefon: 01234567890\nStatus: 3\nZiel: Hotel Musterstadt\nETA: 18:45\nMitteilung: Anfahrt zur Übernachtung", NOW, TZ);
    expect(p.errors).toEqual([]);
    expect(p.caseId).toBe("DRK-2026-12345");
    expect(p.registration).toEqual({ organization: "DRK KV Musterstadt", callSign: "RTW 01", phone: "01234567890" });
    expect(p.drafts.map((d) => d.type)).toEqual(["STATUS", "NEXT_DESTINATION", "ETA", "MESSAGE"]);
    expect(p.drafts[2].payload.etaAt).toBe("2026-11-20T17:45:00.000Z");
  });
  it("Fahrtunterbrechung mit Weiterfahrt morgen", () => {
    const p = parseTextMessage("DRK-2026-12345\nHotel erreicht\nÜbernachtung\nEreigniszeit: 18:40\nWeiterfahrt: Morgen 07:30", Date.parse("2026-11-20T17:45:00Z"), TZ);
    expect(p.errors).toEqual([]);
    const it = p.drafts.find((d) => d.type === "INTERRUPTION_START")!;
    expect(it.payload.reason).toBe("HOTEL_OVERNIGHT");
    expect(it.payload.expectedResumeAt).toBe("2026-11-21T06:30:00.000Z");
    expect(p.occurredAt).toBe("2026-11-20T17:40:00.000Z");
  });
  it("Fortsetzung, verspätete Meldung, ETA, Abschluss, km", () => {
    expect(parseTextMessage("DRK-2026-12345\nStatus 3\nFahrt fortsetzen\nETA: 08:15", NOW, TZ).drafts.map((d) => d.type)).toEqual(["STATUS", "ETA", "INTERRUPTION_END"]);
    const late = parseTextMessage("DRK-2026-12345\nStatus 4\nEreigniszeit: 08:12\nMitteilung: Patient noch nicht transportbereit", NOW, TZ);
    expect(late.occurredAt).toBe("2026-11-20T07:12:00.000Z");
    expect(parseTextMessage("DRK-2026-12345\nETA: 14:50", NOW, TZ).drafts[0].payload.etaAt).toBe("2026-11-20T13:50:00.000Z");
    expect(parseTextMessage("DRK-2026-12345\nStatus 8\nAbschlussmeldung: Ohne Besonderheiten", NOW, TZ).drafts[1].payload).toEqual({ category: "NONE" });
    expect(parseTextMessage("DRK-2026-12345\nStatus 2\nGesamtkilometer: 487", NOW, TZ).drafts[1].payload).toEqual({ km: 487 });
  });
  it("Fehlerfälle: fehlende Fall-ID, ungültiger Status, Notfall nicht per Text", () => {
    expect(parseTextMessage("Status 3", NOW, TZ).errors).toContain("Fall-ID bzw. Transportreferenz fehlt");
    expect(parseTextMessage("DRK-2026-12345\nStatus 5", NOW, TZ).errors[0]).toContain("Unbekannter Status");
    const n = parseTextMessage("DRK-2026-12345 Notfall Patient instabil", NOW, TZ);
    expect(n.drafts).toHaveLength(0);
    expect(n.errors[0]).toContain("telefonisch");
  });
  it("Transportreferenz bei mehreren Aufträgen je Fall", () => {
    const p = parseTextMessage("DRK-2026-12345 BT-2026-000042\nStatus 7", NOW, TZ);
    expect(p.transportRef).toBe("BT-2026-000042");
    expect(p.caseId).toBe("DRK-2026-12345");
  });
});

describe("Standortregeln", () => {
  const S = DEFAULT_LOCATION_SETTINGS;
  const active = reduce([created(), ev("STATUS", { status: 3 }, 1)]);
  it("Live-Freigabe nicht vor Beginn, nicht in Ruhezeit, nicht nach Status 2", () => {
    expect(canShareLive(reduce([created()]), S).allowed).toBe(false);
    expect(canShareLive(active, S).allowed).toBe(true);
    const hotel = reduce([created(), ev("STATUS", { status: 3 }, 1), ev("INTERRUPTION_START", { interruptionId: "int-1234", reason: "HOTEL_OVERNIGHT" }, 2)]);
    expect(canShareLive(hotel, S).allowed).toBe(false);
    expect(canRequestOnce(hotel, [], Date.now(), S).allowed).toBe(false);
    const ended = reduce([created(), ev("STATUS", { status: 3 }, 1), ev("STATUS", { status: 2 }, 3)]);
    expect(canShareLive(ended, S).allowed).toBe(false);
    expect(canShareLive(active, { ...S, liveEnabled: false }).allowed).toBe(false);
  });
  it("Schutz vor verdeckter Dauerortung durch wiederholte Einzelanfragen", () => {
    const now = Date.parse("2026-11-20T12:00:00Z");
    const ago = (m: number) => new Date(now - m * 60_000).toISOString();
    expect(canRequestOnce(active, [{ createdAt: ago(1), status: "SENT" }], now, S).allowed).toBe(false);
    expect(canRequestOnce(active, [{ createdAt: ago(2), status: "DECLINED" }], now, S).allowed).toBe(false); // Mindestabstand
    expect(canRequestOnce(active, [{ createdAt: ago(10), status: "DECLINED" }], now, S).allowed).toBe(true);
    const three = [10, 20, 30].map((m) => ({ createdAt: ago(m), status: "FULFILLED" }));
    expect(canRequestOnce(active, three, now, S).allowed).toBe(false);
  });
  it("Obergrenzen der Konfiguration", () => {
    expect(clampLocationSettings({ ...S, onceVisibleMinutes: 500 }).onceVisibleMinutes).toBe(60);
    expect(clampLocationSettings({ ...S, liveMaxHours: 100 }).liveMaxHours).toBe(24);
  });
  it("Aktualität der Live-Position", () => {
    expect(liveFreshness(0, 60_000, S)).toBe("LIVE");
    expect(liveFreshness(0, 300_000, S)).toBe("DELAYED");
    expect(liveFreshness(0, 900_000, S)).toBe("LOST");
  });
});
