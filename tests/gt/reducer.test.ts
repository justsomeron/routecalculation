import { describe, expect, it } from "vitest";
import { reduce, crewView } from "@/lib/gt/domain/reducer";
import { computeWarnings, groupOf, checkKm, DEFAULT_THRESHOLDS } from "@/lib/gt/domain/warnings";
import { nextRegularStatus } from "@/lib/gt/domain/catalog";
import { validateEvent } from "@/lib/gt/domain/events";
import { created, ev, min, T0 } from "./helpers";

const st = (s: 3 | 4 | 7 | 8 | 1 | 2, at: number, rec?: number) => ev("STATUS", { status: s }, at, { receivedMin: rec });

describe("Statusfolge", () => {
  it("klassischer Direkttransport 3→4→7→8→1→2 mit Abschluss und km → COMPLETED", () => {
    const s = reduce([
      created(), st(3, 1), st(4, 30), st(7, 60), st(8, 120),
      ev("CLOSING_REPORT", { category: "NONE" }, 121), st(1, 130), st(2, 180), ev("TOTAL_KM", { km: 212 }, 181),
    ]);
    expect(s.status).toBe(2);
    expect(s.lifecycle).toBe("COMPLETED");
    expect(s.missing).toEqual([]);
    expect(s.statusHistory.every((h) => !h.deviation)).toBe(true);
    expect(groupOf(s)).toBe("CLOSED");
  });

  it("Status 2 ohne km → Fahrt beendet, Abschluss unvollständig", () => {
    const s = reduce([created(), st(3, 1), st(4, 10), st(7, 20), st(8, 30), ev("CLOSING_REPORT", { category: "NONE" }, 31), st(1, 40), st(2, 60)]);
    expect(s.lifecycle).toBe("ENDED_INCOMPLETE");
    expect(s.missing).toEqual(["Gesamtkilometer"]);
    expect(groupOf(s)).toBe("ENDED_INCOMPLETE");
    expect(computeWarnings(s, T0 + 70 * 60_000).map((w) => w.code)).toContain("KM_MISSING");
  });

  it("Status 1 schließt nicht ab (nachgelagerter Crew-Transfer)", () => {
    const s = reduce([created(), st(3, 1), st(4, 10), st(7, 20), st(8, 30), ev("CLOSING_REPORT", { category: "NONE" }, 31), st(1, 40), ev("PHASE", { phase: "CREW_TRANSFER_AFTER" }, 41)]);
    expect(s.lifecycle).toBe("ACTIVE");
    expect(s.phase?.phase).toBe("CREW_TRANSFER_AFTER");
    expect(groupOf(s)).toBe("CREW_TRANSFER");
  });

  it("verspätete Meldung wird chronologisch eingeordnet und setzt Status nicht zurück", () => {
    // Status 7 um 60 gemeldet, danach kommt Status 4 (Ereignis 30) verspätet um 65 an
    const s = reduce([created(), st(3, 1), st(7, 60), st(4, 30, 65)]);
    expect(s.status).toBe(7);
    expect(s.statusHistory.map((h) => h.status)).toEqual([3, 4, 7]);
    const late = s.statusHistory.find((h) => h.status === 4)!;
    expect(late.late).toBe(true);
    expect(late.receivedAt).toBe(min(65));
  });

  it("wiederholter Status erzeugt keinen neuen Auftrag und behält Statusbeginn", () => {
    const s = reduce([created(), st(3, 1), st(3, 600)]);
    expect(s.status).toBe(3);
    expect(s.statusAt).toBe(min(1));
    expect(s.statusHistory[1].repeated).toBe(true);
  });

  it("übersprungener Status wird als Abweichung markiert, aber angenommen", () => {
    const s = reduce([created(), st(3, 1), st(7, 20)]);
    expect(s.status).toBe(7);
    expect(s.statusHistory[1].deviation).toBe(true);
  });

  it("numerische Reihenfolge wird nicht interpretiert (nächster regulärer Status)", () => {
    expect(nextRegularStatus(null, "PATIENT")).toBe(3);
    expect(nextRegularStatus(3, "PATIENT")).toBe(4);
    expect(nextRegularStatus(4, "PATIENT")).toBe(7);
    expect(nextRegularStatus(8, "PATIENT")).toBe(1);
    expect(nextRegularStatus(1, "PATIENT")).toBe(2);
    expect(nextRegularStatus(2, "PATIENT")).toBeNull();
    expect(nextRegularStatus(3, "CREW_ONLY")).toBe(2);
  });
});

describe("Sonderkonstellationen", () => {
  it("reiner Crew-Transfer: 3 → 2 + km genügt, keine Abschlussmeldung nötig", () => {
    const s = reduce([created("CREW_ONLY"), st(3, 1), st(2, 90), ev("TOTAL_KM", { km: 80 }, 91)]);
    expect(s.lifecycle).toBe("COMPLETED");
    expect(s.statusHistory.every((h) => !h.deviation)).toBe(true);
  });

  it("Patiententransport fehlt Abschlussmeldung bei Status 2", () => {
    const s = reduce([created(), st(3, 1), st(4, 10), st(7, 20), st(8, 30), st(1, 40), st(2, 60), ev("TOTAL_KM", { km: 10 }, 61)]);
    expect(s.missing).toEqual(["Abschlussmeldung"]);
  });

  it("Abbruch vor Patientenaufnahme: Grund + km genügen", () => {
    const s = reduce([created(), st(3, 1), ev("ABORT", { reason: "Transport durch Klinik abgesagt" }, 50), ev("TOTAL_KM", { km: 34 }, 51)]);
    expect(s.lifecycle).toBe("COMPLETED");
    expect(s.aborted?.reason).toContain("abgesagt");
  });

  it("Stornierung schließt sofort ab", () => {
    const s = reduce([created("PATIENT", "MOC"), ev("CANCEL", { reason: "Flug verschoben" }, 5, { actor: "MOC" })]);
    expect(s.lifecycle).toBe("CANCELLED");
  });

  it("vom MOC vorbereitet → PREPARED und verifiziert; Selbstanmeldung unverifiziert", () => {
    expect(reduce([created("PATIENT", "MOC")]).lifecycle).toBe("PREPARED");
    expect(reduce([created("PATIENT", "MOC")]).verified).toBe(true);
    const self = reduce([created(), st(3, 1)]);
    expect(self.verified).toBe(false);
    expect(computeWarnings(self, T0).map((w) => w.code)).toContain("UNVERIFIED");
  });
});

describe("Mehrtägiger Transport mit Hotelübernachtung (Beispiel D)", () => {
  const day = 24 * 60;
  const evts = () => [
    created(), st(3, 0),
    ev("PHASE", { phase: "APPROACH_HOTEL" }, 10),
    ev("ETA", { etaAt: min(600), target: { label: "Hotel Musterstadt" } }, 11),
    ev("INTERRUPTION_START", { interruptionId: "int-0001", reason: "HOTEL_OVERNIGHT", place: { label: "Hotel Musterstadt" }, expectedResumeAt: min(day - 30) }, 590),
  ];

  it("Status bleibt 3, Unterbrechung aktiv, ETA überholt", () => {
    const s = reduce(evts());
    expect(s.status).toBe(3);
    expect(s.interruption?.reason).toBe("HOTEL_OVERNIGHT");
    expect(s.eta?.state).toBe("STALE_INTERRUPTION");
    expect(groupOf(s)).toBe("INTERRUPTED");
  });

  it("keine Anfahrt-Warnung während geplanter Übernachtung; Hinweis bei überschrittener Weiterfahrt", () => {
    const s = reduce(evts());
    const atNight = computeWarnings(s, T0 + (day - 60) * 60_000).map((w) => w.code);
    expect(atNight).not.toContain("LONG_APPROACH");
    expect(atNight).not.toContain("ETA_OVERDUE");
    const late = computeWarnings(s, T0 + (day + 30) * 60_000).map((w) => w.code);
    expect(late).toContain("RESUME_OVERDUE");
  });

  it("Fortsetzung am Folgetag – ein Auftrag, Übernachtung aus Anfahrtsdauer herausgerechnet", () => {
    const s = reduce([...evts(), ev("INTERRUPTION_END", { interruptionId: "int-0001" }, day - 20), ev("ETA", { etaAt: min(day + 40), target: { label: "Krankenhaus" } }, day - 19), st(4, day + 45)]);
    expect(s.interruption).toBeNull();
    expect(s.interruptions[0].endedAt).toBe(min(day - 20));
    expect(s.eta?.state).toBe("REACHED");
    expect(s.status).toBe(4);
    // Anfahrt: 3 von 0 bis jetzt; mit Übernachtung wäre es > 240 min
    const s3 = reduce([...evts(), ev("INTERRUPTION_END", { interruptionId: "int-0001" }, day - 20)]);
    // 590 min Anfahrt + 30 min nach Weiterfahrt = 620 min; ohne Abzug wären es 1450 min
    const t = { ...DEFAULT_THRESHOLDS, approachMin: 700 };
    expect(computeWarnings(s3, T0 + (day + 10) * 60_000, t).map((x) => x.code)).not.toContain("LONG_APPROACH");
    expect(computeWarnings(s3, T0 + (day + 120) * 60_000, t).map((x) => x.code)).toContain("LONG_APPROACH");
  });
});

describe("Phase und ETA", () => {
  it("Phase verändert den Status nicht und verfällt bei Statuswechsel", () => {
    const s1 = reduce([created(), st(3, 1), ev("PHASE", { phase: "APPROACH_HOTEL" }, 2)]);
    expect(s1.status).toBe(3);
    expect(s1.phase?.phase).toBe("APPROACH_HOTEL");
    const s2 = reduce([created(), st(3, 1), ev("PHASE", { phase: "APPROACH_HOTEL" }, 2), st(4, 30)]);
    expect(s2.phase).toBeNull();
  });

  it("ETA-Historie mit Abweichung zur vorherigen ETA (gleiches Ziel)", () => {
    const s = reduce([
      created(), st(3, 1),
      ev("ETA", { etaAt: min(60), target: { label: "Krankenhaus Musterstadt" } }, 2),
      ev("ETA", { etaAt: min(75), target: { label: "Krankenhaus Musterstadt" } }, 30),
    ]);
    expect(s.etaHistory).toHaveLength(2);
    expect(s.etaHistory[0].state).toBe("SUPERSEDED");
    expect(s.eta?.previousEtaAt).toBe(min(60));
    expect(s.nextDestination?.label).toBe("Krankenhaus Musterstadt");
  });

  it("überschrittene ETA ist nur Hinweis", () => {
    const s = reduce([created(), st(3, 1), ev("ETA", { etaAt: min(60), target: { label: "KH" } }, 2)]);
    expect(computeWarnings(s, T0 + 90 * 60_000).map((w) => w.code)).toContain("ETA_OVERDUE");
    expect(s.emergencies).toHaveLength(0);
  });

  it("ETA auf Wegpunkt gilt mit tatsächlicher Ankunft als erledigt", () => {
    const s = reduce([
      created(), st(3, 1),
      ev("WAYPOINT_ADD", { waypointId: "wp-airport", kind: "AIRPORT", purpose: "CREW_PICKUP", label: "Flughafen FRA T1" }, 2),
      ev("ETA", { etaAt: min(50), target: { waypointId: "wp-airport", label: "Flughafen FRA T1" } }, 3),
      ev("WAYPOINT_UPDATE", { waypointId: "wp-airport", actualArrival: min(48) }, 48),
    ]);
    expect(s.status).toBe(3);
    expect(s.eta?.state).toBe("REACHED");
    expect(s.waypoints[0].actualArrival).toBe(min(48));
  });
});

describe("Notfall und Zieländerung", () => {
  it("Notfall bei Status 7: Status bleibt, Originalziel erhalten, ETA überholt", () => {
    const s = reduce([
      created(), st(3, 1), st(4, 10), st(7, 20),
      ev("ETA", { etaAt: min(120), target: { label: "Flughafen" } }, 21),
      ev("EMERGENCY", { emergencyId: "em-00001", description: "Zustandsverschlechterung", newDestination: "Krankenhaus Musterstadt" }, 40),
    ]);
    expect(s.status).toBe(7);
    expect(s.emergencies[0].originalDestination?.label).toBe("Flughafen");
    expect(s.emergencies[0].newDestination).toBe("Krankenhaus Musterstadt");
    expect(s.eta?.state).toBe("STALE_EMERGENCY");
    expect(groupOf(s)).toBe("EMERGENCY");
  });

  it("Notfall mit noch unbekanntem Zielkrankenhaus, später ergänzt, dann Status 8", () => {
    const s = reduce([
      created(), st(3, 1), st(4, 10), st(7, 20),
      ev("EMERGENCY", { emergencyId: "em-00002", description: "Atemnot", newDestination: null }, 40),
      ev("EMERGENCY_UPDATE", { emergencyId: "em-00002", newDestination: "Uniklinik Beispiel" }, 45),
      st(8, 60),
    ]);
    expect(s.emergencies[0].newDestination).toBe("Uniklinik Beispiel");
    expect(s.emergencies[0].updates).toHaveLength(1);
    expect(s.nextDestination?.label).toBe("Uniklinik Beispiel");
    expect(s.status).toBe(8);
  });

  it("Abschlussmeldung verdeckt frühere Besonderheiten nicht", () => {
    const s = reduce([
      created(), st(3, 1), st(4, 10), ev("MESSAGE", { text: "Patient noch nicht transportbereit" }, 11), st(7, 40), st(8, 90),
      ev("CLOSING_REPORT", { category: "NONE", noFurther: true }, 91),
    ]);
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0].relatedStatus).toBe(4);
    expect(s.closingReport?.noFurther).toBe(true);
  });
});

describe("Korrekturen", () => {
  it("Ereigniszeit korrigieren ordnet neu ein, Original bleibt nachvollziehbar", () => {
    const s4 = st(4, 40);
    const s = reduce([
      created(), st(3, 1), s4,
      ev("CORRECTION", { targetEventId: s4.id, changes: {}, newOccurredAt: min(28), reason: "Ankunft war früher" }, 45),
    ]);
    expect(s.statusAt).toBe(min(28));
    expect(s.corrections[0]).toMatchObject({ field: "Ereigniszeit", oldValue: min(40), newValue: min(28) });
    expect(s.statusHistory[1].corrected).toBe(true);
  });

  it("Mitteilung korrigieren / zurückziehen behält Originaltext", () => {
    const m = ev("MESSAGE", { text: "Fluzeug verspätet" }, 5);
    const s = reduce([created(), st(3, 1), m, ev("CORRECTION", { targetEventId: m.id, changes: { text: "Flugzeug verspätet" } }, 6)]);
    expect(s.messages[0].text).toBe("Flugzeug verspätet");
    expect(s.messages[0].originalText).toBe("Fluzeug verspätet");
    const v = reduce([created(), st(3, 1), m, ev("CORRECTION", { targetEventId: m.id, changes: {}, void: true }, 6)]);
    expect(v.messages[0].voided).toBe(true);
  });

  it("nicht korrigierbare Felder werden ignoriert", () => {
    const k = ev("TOTAL_KM", { km: 4870 }, 5);
    const s = reduce([created(), k, ev("CORRECTION", { targetEventId: k.id, changes: { km: 487, foo: 1 } }, 6)]);
    expect(s.totalKm?.km).toBe(487);
    expect(s.corrections.map((c) => c.field)).toEqual(["km"]);
  });

  it("Stammdatenänderung dokumentiert alt/neu", () => {
    const s = reduce([created(), ev("DETAILS_UPDATE", { phone: "+491709990000", reason: "Tippfehler" }, 3)]);
    expect(s.phone).toBe("+491709990000");
    expect(s.corrections[0]).toMatchObject({ field: "phone", oldValue: "+491701234567", newValue: "+491709990000" });
  });
});

describe("Crew-Sicht und Validierung", () => {
  it("interne Vermerke sind für Transportpartner unsichtbar", () => {
    const s = reduce([created(), ev("INTERNAL_NOTE", { text: "Rückruf Klinik" }, 2, { actor: "MOC" })]);
    expect(s.internalNotes).toHaveLength(1);
    const c = crewView(s);
    expect(c.internalNotes).toHaveLength(0);
    expect(c.timeline.some((t) => t.type === "INTERNAL_NOTE")).toBe(false);
  });

  it("Crew darf keine MOC-/Systemereignisse erzeugen", () => {
    const now = Date.now();
    const iso = new Date(now).toISOString();
    expect(validateEvent({ type: "INTERNAL_NOTE", payload: { text: "x" }, occurredAt: iso }, "CREW", now).ok).toBe(false);
    expect(validateEvent({ type: "LOCATION_SHARING_STARTED", payload: { consentId: "abcdef" }, occurredAt: iso }, "MOC", now).ok).toBe(false);
    expect(validateEvent({ type: "STATUS", payload: { status: 5 }, occurredAt: iso }, "CREW", now).ok).toBe(false);
    expect(validateEvent({ type: "STATUS", payload: { status: 7 }, occurredAt: iso }, "CREW", now).ok).toBe(true);
  });

  it("Ereigniszeit in der Zukunft wird abgelehnt", () => {
    const now = Date.now();
    const r = validateEvent({ type: "STATUS", payload: { status: 3 }, occurredAt: new Date(now + 3600_000).toISOString() }, "CREW", now);
    expect(r.ok).toBe(false);
  });

  it("Besonderheiten verlangen Beschreibung", () => {
    const iso = new Date().toISOString();
    expect(validateEvent({ type: "CLOSING_REPORT", payload: { category: "MEDICAL" }, occurredAt: iso }, "CREW", Date.now()).ok).toBe(false);
    expect(validateEvent({ type: "CLOSING_REPORT", payload: { category: "MEDICAL", text: "Übelkeit" }, occurredAt: iso }, "CREW", Date.now()).ok).toBe(true);
  });

  it("km-Plausibilität", () => {
    expect(checkKm(487).needsConfirm).toBe(false);
    expect(checkKm(0).needsConfirm).toBe(true);
    expect(checkKm(DEFAULT_THRESHOLDS.kmConfirmAbove + 1).needsConfirm).toBe(true);
    expect(checkKm(-1).ok).toBe(false);
    expect(checkKm(1.5).ok).toBe(false);
  });
});
