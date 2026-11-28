"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { STATUS_LABELS, type StatusCode } from "@/lib/gt/domain/catalog";
import { deviceTz, saveAccess } from "@/lib/gt/client/crewStore";
import { Btn, ClockPicker, EventTimeField, Field, inputCls, useClientValue } from "@/components/gt/ui";

type LinkInfo = { mode: "organization" | "transport"; organization: { id: string; name: string }; vehicles: { id: string; callSign: string; defaultPhone: string | null }[] };
type Prepared = { id: string; reference: string; lifecycle: string; kind: string; callSign: string | null };

const LS_LAST = "gt.crew.lastEntry.v1";

/** Erstanmeldung eines Transports über den Organisations-Link (ohne Konto). */
export default function Register() {
  const router = useRouter();
  const token = useClientValue(() => location.hash.slice(1)) ?? "";
  const hashRead = useClientValue(() => "1") === "1";
  const lastRaw = useClientValue(() => { try { return localStorage.getItem(LS_LAST) ?? "{}"; } catch { return "{}"; } });
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [fetchError, setError] = useState<string | null>(null);
  const error = fetchError ?? (hashRead && !token ? "Link unvollständig – bitte den vollständigen Organisations-Link öffnen." : null);
  const [caseId, setCaseId] = useState("");
  const [vehicleId, setVehicleId] = useState<string>("");
  const [callSignInput, setCallSign] = useState<string | null>(null);
  const [phoneInput, setPhone] = useState<string | null>(null);
  const last = (() => { try { return JSON.parse(lastRaw ?? "{}") as { callSign?: string; phone?: string }; } catch { return {}; } })();
  const callSign = callSignInput ?? last.callSign ?? "";
  const phone = phoneInput ?? last.phone ?? "";
  const [kind, setKind] = useState<"PATIENT" | "CREW_ONLY">("PATIENT");
  const [status, setStatus] = useState<StatusCode>(3);
  const [time, setTime] = useState<Date | null>(null);
  const [target, setTarget] = useState("");
  const [withEta, setWithEta] = useState(false);
  const [eta, setEta] = useState(() => new Date(Date.now() + 45 * 60_000));
  const [msg, setMsg] = useState("");
  const [prepared, setPrepared] = useState<Prepared[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = token;
    if (!t) return;
    fetch("/api/gt/crew/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t }) })
      .then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error); if (b.mode === "transport") { location.replace("/t/beitreten#" + t); return; } setInfo(b); })
      .catch((e) => setError(e.message));
  }, [token]);

  const pickVehicle = (id: string) => {
    setVehicleId(id);
    const v = info?.vehicles.find((x) => x.id === id);
    if (v) { setCallSign(v.callSign); if (v.defaultPhone) setPhone(v.defaultPhone); }
  };

  const submit = async (extra: { joinTransportId?: string; forceNew?: boolean } = {}) => {
    setBusy(true);
    setError(null);
    const occurredAt = (time ?? new Date()).toISOString();
    const tz = deviceTz();
    const ev = (type: string, payload: object) => ({ id: crypto.randomUUID(), type, occurredAt, occurredTz: tz, payload });
    const initialEvents = [ev("STATUS", { status })];
    if (target.trim()) initialEvents.push(withEta ? ev("ETA", { etaAt: eta.toISOString(), target: { label: target.trim() } }) : ev("NEXT_DESTINATION", { target: { label: target.trim() } }));
    if (msg.trim()) initialEvents.push(ev("MESSAGE", { text: msg.trim() }));
    try {
      const r = await fetch("/api/gt/crew/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, caseId, callSign, vehicleId: vehicleId || null, phone, kind, initialEvents, ...extra }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      if (b.status === "choose") { setPrepared(b.prepared); return; }
      try { localStorage.setItem(LS_LAST, JSON.stringify({ callSign, phone })); } catch {}
      saveAccess({ transportId: b.transportId, token: b.credential, reference: b.reference, caseId: caseId.toUpperCase(), organizationName: info?.organization.name, addedAt: new Date().toISOString() });
      // Beim Beitritt zu einem vorbereiteten Auftrag die Startmeldungen nachreichen
      if (b.status === "joined") {
        await fetch(`/api/gt/crew/transports/${b.transportId}/events`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${b.credential}` }, body: JSON.stringify({ events: initialEvents }) }).catch(() => {});
      }
      history.replaceState(null, "", "/t/anmelden");
      router.replace(`/t/${b.transportId}`);
    } catch (e) {
      setError((e as Error).message || "Keine Verbindung – bitte erneut versuchen");
    } finally {
      setBusy(false);
    }
  };

  const valid = caseId.trim().length >= 3 && callSign.trim() && phone.replace(/[^\d]/g, "").length >= 6;

  return (
    <main className="mx-auto max-w-md space-y-4 p-4 pb-16">
      <h1 className="text-2xl font-bold">Transport anmelden</h1>
      {info && <p className="text-sm text-slate-600 dark:text-slate-300">Organisation: <b>{info.organization.name}</b></p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>}
      {info && !prepared && (
        <div className="space-y-4">
          <Field label="Fall-ID (Pflicht)"><input className={inputCls + " uppercase"} value={caseId} onChange={(e) => setCaseId(e.target.value)} placeholder="z. B. DRK-2026-12345" autoCapitalize="characters" autoComplete="off" /></Field>
          {info.vehicles.length > 0 && (
            <Field label="Fahrzeug">
              <select className={inputCls} value={vehicleId} onChange={(e) => pickVehicle(e.target.value)}>
                <option value="">– anderes / neues Fahrzeug –</option>
                {info.vehicles.map((v) => <option key={v.id} value={v.id}>{v.callSign}</option>)}
              </select>
            </Field>
          )}
          <Field label="Fahrzeugkennung / Funkrufname (Pflicht)"><input className={inputCls} value={callSign} onChange={(e) => { setCallSign(e.target.value); setVehicleId(""); }} placeholder="z. B. RTW 01" /></Field>
          <Field label="Telefonische Erreichbarkeit (Pflicht)"><input className={inputCls} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+49 …" /></Field>
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-1 text-sm font-semibold">Art des Auftrags</legend>
            {(["PATIENT", "CREW_ONLY"] as const).map((k) => (
              <button key={k} type="button" onClick={() => { setKind(k); if (k === "CREW_ONLY" && ![3, 2].includes(status)) setStatus(3); }} className={`min-h-12 rounded-lg border-2 p-2 text-sm ${kind === k ? "border-red-700 bg-red-50 font-bold dark:bg-red-950" : "border-slate-300 dark:border-slate-600"}`}>{k === "PATIENT" ? "Patiententransport" : "Reiner Crew-Transfer"}</button>
            ))}
          </fieldset>
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Aktueller Status</legend>
            <div className="grid grid-cols-3 gap-2">
              {([3, 4, 7, 8, 1, 2] as StatusCode[]).map((s) => (
                <button key={s} type="button" onClick={() => setStatus(s)} className={`min-h-14 rounded-lg border-2 p-1 ${status === s ? "border-red-700 bg-red-50 dark:bg-red-950" : "border-slate-300 dark:border-slate-600"}`}>
                  <span className="block text-xl font-black">{s}</span>
                  <span className="block text-xs">{STATUS_LABELS[s]}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <EventTimeField value={time} onChange={setTime} />
          <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
            <summary className="cursor-pointer text-sm font-semibold">Optional: Ziel, ETA, Mitteilung</summary>
            <div className="mt-3 space-y-3">
              <Field label="Nächster Zielort"><input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} maxLength={200} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={withEta} onChange={(e) => setWithEta(e.target.checked)} disabled={!target.trim()} /> ETA angeben</label>
              {withEta && <ClockPicker label="ETA" value={eta} onChange={setEta} mode="future" />}
              <Field label="Mitteilung"><textarea className={inputCls + " min-h-20 py-2"} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} /></Field>
            </div>
          </details>
          <p className="text-xs text-slate-500">Die Live-Standortfreigabe ist standardmäßig aus und kann nach der Anmeldung freiwillig aktiviert werden. Selbst angemeldete Transporte prüft das MOC.</p>
          <Btn variant="primary" className="w-full min-h-14 text-lg" disabled={!valid || busy} onClick={() => submit()}>{busy ? "Wird angemeldet …" : "Transport anmelden"}</Btn>
        </div>
      )}
      {prepared && (
        <div className="space-y-3 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 dark:bg-amber-950">
          <p className="font-semibold">Für diese Fall-ID hat das MOC bereits {prepared.length === 1 ? "einen Auftrag" : "Aufträge"} für Ihre Organisation angelegt.</p>
          {prepared.map((p) => (
            <Btn key={p.id} variant="primary" className="w-full" disabled={busy} onClick={() => submit({ joinTransportId: p.id })}>
              {p.reference} übernehmen{p.callSign ? ` (${p.callSign})` : ""}
            </Btn>
          ))}
          <Btn className="w-full" disabled={busy} onClick={() => submit({ forceNew: true })}>Trotzdem neuen, zusätzlichen Auftrag anlegen</Btn>
          <button type="button" className="text-sm underline" onClick={() => setPrepared(null)}>Zurück</button>
        </div>
      )}
    </main>
  );
}
