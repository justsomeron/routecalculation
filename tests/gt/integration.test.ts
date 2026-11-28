/**
 * Integrationstests gegen eine echte PostgreSQL-Datenbank (DATABASE_URL).
 * Nur synthetische Testdaten. Werden übersprungen, wenn keine DB verfügbar ist.
 */
import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { appendEvents, createTransport, acknowledge } from "@/lib/gt/server/service";
import { createLink, registerViaOrgLink, joinViaTransportLink } from "@/lib/gt/server/links";
import { requireCrew } from "@/lib/gt/server/access";
import { createRequest, crewRespond, purgeExpired, startLive, liveFix, cancelRequest } from "@/lib/gt/server/location";
import { buildSummaries, buildCrewDto } from "@/lib/gt/server/projection";
import { getSettings, subscribe, type BusMessage } from "@/lib/gt/server/core";

const HAS_DB = !!process.env.DATABASE_URL;
const d = HAS_DB ? describe : describe.skip;

const iso = (offsetMin = 0) => new Date(Date.now() + offsetMin * 60_000).toISOString();
const evt = (type: string, payload: object, offsetMin = 0) => ({ id: randomUUID(), type, occurredAt: iso(offsetMin), payload });
const bearer = (t: string) => new Request("http://x/", { headers: { authorization: `Bearer ${t}`, "x-forwarded-for": "10.0.0." + Math.floor(Math.random() * 200) } });
const MOC = { kind: "MOC" as const, label: "MOC Test", channel: "MOC", userId: "u-test" };
let orgA: string;
let orgB: string;
const ip = () => "10.1." + Math.floor(Math.random() * 250) + "." + Math.floor(Math.random() * 250);

d("Bodentransport – Server mit PostgreSQL", () => {
  beforeAll(async () => {
    const mk = (name: string) => prisma.organization.create({ data: { name, type: "KREISVERBAND", lat: 50, lng: 8 } });
    orgA = (await mk("TEST KV Alpha " + randomUUID().slice(0, 6))).id;
    orgB = (await mk("TEST KV Beta " + randomUUID().slice(0, 6))).id;
  });

  it("Selbstanmeldung über Organisations-Link → Crew-Token nur für diesen Transport", async () => {
    const link = await createLink({ organizationId: orgA, label: "Test", validDays: 1, actor: { userId: "u-test", name: "MOC Test" } });
    const token = link.path.split("#")[1];
    const r = await registerViaOrgLink({ token, caseId: "drk-2026-90001", callSign: "RTW 01", phone: "0170 1234567", initialEvents: [evt("STATUS", { status: 3 })] }, ip());
    expect(r.status).toBe("created");
    if (r.status !== "created") return;
    const t = await prisma.gtTransport.findUniqueOrThrow({ where: { id: r.transportId } });
    expect(t.caseId).toBe("DRK-2026-90001");
    expect(t.status).toBe(3);
    expect(t.verified).toBe(false);
    expect((await requireCrew(bearer(r.credential), r.transportId)).transportId).toBe(r.transportId);
    // Anderer Transport mit demselben Token → abgelehnt
    const other = await createTransport({ organizationId: orgB, caseId: "DRK-2026-90001", kind: "PATIENT", via: "MOC" }, MOC);
    await expect(requireCrew(bearer(r.credential), other.id)).rejects.toThrow(/nicht berechtigt|ungültig/);
    await expect(requireCrew(bearer("x".repeat(43)), r.transportId)).rejects.toThrow();
  });

  it("Fall-ID allein berechtigt nicht: vorbereiteter Auftrag fremder Organisation wird nicht angeboten", async () => {
    const prepared = await createTransport({ organizationId: orgB, caseId: "DRK-2026-90002", kind: "PATIENT", via: "MOC" }, MOC);
    const link = await createLink({ organizationId: orgA, label: "Test", validDays: 1, actor: { userId: "u-test", name: "MOC" } });
    const token = link.path.split("#")[1];
    const r = await registerViaOrgLink({ token, caseId: "DRK-2026-90002", callSign: "KTW 2", phone: "+49301234567" }, ip());
    expect(r.status).toBe("created");
    if (r.status === "created") expect(r.transportId).not.toBe(prepared.id);
    await expect(registerViaOrgLink({ token, caseId: "DRK-2026-90002", callSign: "KTW 2", phone: "+49301234567", joinTransportId: prepared.id }, ip())).rejects.toThrow(/nicht Ihrer Organisation/);
  });

  it("vorbereiteter Auftrag eigener Organisation wird zur Auswahl angeboten; Auftrags-Link tritt bei", async () => {
    const prepared = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90003", kind: "PATIENT", via: "MOC" }, MOC);
    const orgLink = (await createLink({ organizationId: orgA, label: "T", validDays: 1, actor: { userId: "u", name: "M" } })).path.split("#")[1];
    const r = await registerViaOrgLink({ token: orgLink, caseId: "DRK-2026-90003", callSign: "RTW 3", phone: "+49301234567" }, ip());
    expect(r.status).toBe("choose");
    const j = await registerViaOrgLink({ token: orgLink, caseId: "DRK-2026-90003", callSign: "RTW 3", phone: "+49301234567", joinTransportId: prepared.id }, ip());
    expect(j.status).toBe("joined");
    const tLink = (await createLink({ organizationId: orgA, transportId: prepared.id, label: "A", validDays: 1, actor: { userId: "u", name: "M" } })).path.split("#")[1];
    const joined = await joinViaTransportLink(tLink, ip());
    expect(joined.transportId).toBe(prepared.id);
  });

  it("widerrufener Link ist ungültig", async () => {
    const l = await createLink({ organizationId: orgA, label: "T", validDays: 1, actor: { userId: "u", name: "M" } });
    await prisma.gtAccessLink.update({ where: { id: l.id }, data: { revokedAt: new Date() } });
    await expect(registerViaOrgLink({ token: l.path.split("#")[1], caseId: "DRK-2026-90004", callSign: "X", phone: "+49301234567" }, ip())).rejects.toThrow(/widerrufen/);
  });

  it("idempotente Übertragung: gleiche Ereignis-ID → Duplikat, anderer Inhalt → abgelehnt", async () => {
    const t = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90005", kind: "PATIENT", via: "MOC" }, MOC);
    const e = evt("STATUS", { status: 3 });
    const crew = { kind: "CREW" as const, label: "RTW", channel: "APP" };
    expect((await appendEvents(t.id, [e], crew)).results[0].result).toBe("accepted");
    expect((await appendEvents(t.id, [e], crew)).results[0].result).toBe("duplicate");
    expect((await appendEvents(t.id, [{ ...e, payload: { status: 4 } }], crew)).results[0].result).toBe("rejected");
    expect(await prisma.gtEvent.count({ where: { transportId: t.id, type: "STATUS" } })).toBe(1);
  });

  it("Ereignisse sind append-only (Datenbank-Trigger)", async () => {
    const ev = await prisma.gtEvent.findFirstOrThrow();
    await expect(prisma.gtEvent.update({ where: { id: ev.id }, data: { actorLabel: "manipuliert" } })).rejects.toThrow();
    await expect(prisma.gtEvent.delete({ where: { id: ev.id } })).rejects.toThrow();
  });

  it("Crew darf nicht stornieren, keine internen Vermerke, keine fremden Einträge korrigieren", async () => {
    const t = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90006", kind: "PATIENT", via: "MOC" }, MOC);
    const crew = { kind: "CREW" as const, label: "RTW", channel: "APP" };
    const note = evt("INTERNAL_NOTE", { text: "intern" });
    await appendEvents(t.id, [note], MOC);
    const r = await appendEvents(t.id, [evt("CANCEL", { reason: "x" }), evt("INTERNAL_NOTE", { text: "y" }), evt("CORRECTION", { targetEventId: note.id, changes: { text: "z" } })], crew);
    expect(r.results.map((x) => x.result)).toEqual(["rejected", "rejected", "rejected"]);
  });

  it("Notfall: Bus-Alarm, Kenntnisnahme protokolliert, Hervorhebung bleibt bis Erledigung", async () => {
    const t = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90007", kind: "PATIENT", via: "MOC" }, MOC);
    const crew = { kind: "CREW" as const, label: "RTW", channel: "APP" };
    await appendEvents(t.id, [evt("STATUS", { status: 3 }, -30), evt("STATUS", { status: 4 }, -20), evt("STATUS", { status: 7 }, -10)], crew);
    const seen: BusMessage[] = [];
    const unsub = subscribe((m) => seen.push(m));
    const em = evt("EMERGENCY", { emergencyId: "em-test-1", description: "Zustandsverschlechterung", newDestination: null });
    await appendEvents(t.id, [em], crew);
    unsub();
    expect(seen.some((m) => m.kind === "emergency" && m.eventId === em.id)).toBe(true);
    const settings = await getSettings();
    let [s] = await buildSummaries({ id: t.id }, settings);
    expect(s.group).toBe("EMERGENCY");
    expect(s.status).toBe(7);
    expect(s.emergencies[0].acks).toHaveLength(0);
    await acknowledge([em.id], "u-moc-1", "Disponent Eins");
    [s] = await buildSummaries({ id: t.id }, settings);
    expect(s.emergencies[0].acks[0].userName).toBe("Disponent Eins");
    expect(s.group).toBe("EMERGENCY"); // Kenntnisnahme ≠ erledigt
  });

  it("einmalige Standortanfrage: Zustimmung nötig, Sichtbarkeit begrenzt, Löschung unabhängig vom Client", async () => {
    const t = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90008", kind: "PATIENT", via: "MOC" }, MOC);
    await appendEvents(t.id, [evt("STATUS", { status: 3 })], { kind: "CREW", label: "RTW", channel: "APP" });
    const { id: rid } = await createRequest(t.id, { userId: "u", name: "MOC" }, "Treffpunkt Flughafen");
    // Anfrage selbst liefert keine Position
    expect(await prisma.gtLocation.count({ where: { transportId: t.id } })).toBe(0);
    await expect(createRequest(t.id, { userId: "u", name: "MOC" }, "nochmal")).rejects.toThrow(/bereits eine Anfrage offen/);
    await expect(crewRespond(t.id, rid, { action: "fulfill", lat: 50.1, lng: 8.6, accuracyM: 12, capturedAt: iso() })).rejects.toThrow(/zustimmen/);
    await crewRespond(t.id, rid, { action: "accept" });
    await crewRespond(t.id, rid, { action: "fulfill", lat: 50.0333333, lng: 8.5705555, accuracyM: 12.4, capturedAt: iso() });
    const loc = await prisma.gtLocation.findFirstOrThrow({ where: { transportId: t.id, kind: "ONCE" } });
    expect(loc.lat).toBe(50.03333);
    expect(loc.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(15 * 60_000 + 2000);
    // Koordinaten erscheinen nirgends im Ereignisprotokoll
    const evs = await prisma.gtEvent.findMany({ where: { transportId: t.id } });
    expect(JSON.stringify(evs.map((e) => e.payload))).not.toContain("50.03");
    expect(JSON.stringify((await prisma.gtTransport.findUniqueOrThrow({ where: { id: t.id } })).state)).not.toContain("50.03");
    // Ablauf simulieren → Löschjob entfernt Position
    await purgeExpired(Date.now() + 16 * 60_000);
    expect(await prisma.gtLocation.count({ where: { transportId: t.id } })).toBe(0);
  });

  it("abgelaufene Anfrage kann nicht verspätet beantwortet werden; MOC kann stornieren", async () => {
    const t = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90009", kind: "PATIENT", via: "MOC" }, MOC);
    await appendEvents(t.id, [evt("STATUS", { status: 3 })], { kind: "CREW", label: "RTW", channel: "APP" });
    const { id: rid } = await createRequest(t.id, { userId: "u", name: "MOC" }, undefined);
    await prisma.gtLocationRequest.update({ where: { id: rid }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await crewRespond(t.id, rid, { action: "accept" });
    expect((await prisma.gtLocationRequest.findUniqueOrThrow({ where: { id: rid } })).status).toBe("EXPIRED");
    await prisma.gtLocationRequest.update({ where: { id: rid }, data: { createdAt: new Date(Date.now() - 3600_000) } });
    const r2 = await createRequest(t.id, { userId: "u", name: "MOC" }, undefined);
    await cancelRequest(t.id, r2.id);
    expect((await prisma.gtLocationRequest.findUniqueOrThrow({ where: { id: r2.id } })).status).toBe("CANCELLED");
  });

  it("Live-Freigabe endet automatisch bei Hotelübernachtung; keine nachträglichen Positionen", async () => {
    const reg = await registerViaOrgLink({ token: (await createLink({ organizationId: orgA, label: "T", validDays: 1, actor: { userId: "u", name: "M" } })).path.split("#")[1], caseId: "DRK-2026-90010", callSign: "RTW 9", phone: "+49301234567", initialEvents: [evt("STATUS", { status: 3 })] }, ip());
    if (reg.status !== "created") throw new Error("unerwartet");
    const cred = await requireCrew(bearer(reg.credential), reg.transportId);
    await startLive(reg.transportId, cred.credentialId);
    await liveFix(reg.transportId, cred.credentialId, { lat: 50.1, lng: 8.6, accuracyM: 20, capturedAt: iso() });
    await expect(liveFix(reg.transportId, cred.credentialId, { lat: 50.1, lng: 8.6, accuracyM: 20, capturedAt: iso(-30) })).rejects.toThrow(/zu alt/);
    expect(await prisma.gtLocation.count({ where: { transportId: reg.transportId, kind: "LIVE" } })).toBe(1);
    await appendEvents(reg.transportId, [evt("INTERRUPTION_START", { interruptionId: "int-hotel", reason: "HOTEL_OVERNIGHT" })], { kind: "CREW", label: "RTW 9", channel: "APP", credentialId: cred.credentialId });
    expect(await prisma.gtLocation.count({ where: { transportId: reg.transportId } })).toBe(0);
    expect(await prisma.gtLiveConsent.count({ where: { transportId: reg.transportId, endedAt: null } })).toBe(0);
    await expect(liveFix(reg.transportId, cred.credentialId, { lat: 50.1, lng: 8.6, accuracyM: 20, capturedAt: iso() })).rejects.toThrow();
    await expect(createRequest(reg.transportId, { userId: "u", name: "M" }, undefined)).rejects.toThrow(/Übernachtung/);
    // Fortsetzung erfordert neue ausdrückliche Aktivierung
    await appendEvents(reg.transportId, [evt("INTERRUPTION_END", { interruptionId: "int-hotel" })], { kind: "CREW", label: "RTW 9", channel: "APP" });
    const dto = await buildCrewDto(reg.transportId, cred.credentialId, await getSettings());
    expect(dto?.live).toBeNull();
  });

  it("Abschluss: Status 2 + Abschlussmeldung + km → Historie; Crew-Zugang danach befristet", async () => {
    const t = await createTransport({ organizationId: orgA, caseId: "DRK-2026-90011", kind: "PATIENT", via: "MOC" }, MOC);
    const crew = { kind: "CREW" as const, label: "RTW", channel: "APP" };
    await appendEvents(t.id, [3, 4, 7, 8].map((s, i) => evt("STATUS", { status: s }, -60 + i * 10)), crew);
    await appendEvents(t.id, [evt("CLOSING_REPORT", { category: "NONE" }, -19), evt("STATUS", { status: 1 }, -15), evt("STATUS", { status: 2 }, -5)], crew);
    let row = await prisma.gtTransport.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.lifecycle).toBe("ENDED_INCOMPLETE");
    await appendEvents(t.id, [evt("TOTAL_KM", { km: 123 })], crew);
    row = await prisma.gtTransport.findUniqueOrThrow({ where: { id: t.id } });
    expect(row.lifecycle).toBe("COMPLETED");
    expect(row.closedAt).not.toBeNull();
    const active = await buildSummaries({ lifecycle: { in: ["PREPARED", "ACTIVE", "ENDED_INCOMPLETE"] }, id: t.id }, await getSettings());
    expect(active).toHaveLength(0);
    // Nach Abschluss nur noch Korrekturen/Mitteilungen
    const r = await appendEvents(t.id, [evt("STATUS", { status: 3 }), evt("MESSAGE", { text: "Nachtrag: Rechnung folgt" })], crew);
    expect(r.results.map((x) => x.result)).toEqual(["rejected", "accepted"]);
  });
});
