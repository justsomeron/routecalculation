"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ORDER_CONTEXTS, ORDER_CONTEXT_LABELS, WAYPOINT_KINDS, WAYPOINT_KIND_LABELS, WAYPOINT_PURPOSES, WAYPOINT_PURPOSE_LABELS, type OrderContext, type WaypointKind, type WaypointPurpose } from "@/lib/gt/domain/catalog";
import { mocPost } from "@/lib/gt/client/live";
import { Btn, Field, inputCls } from "@/components/gt/ui";

type Org = { id: string; name: string; parent: { name: string } | null; gtVehicles: { id: string; callSign: string; defaultPhone: string | null }[] };
type Wp = { kind: WaypointKind; purpose?: WaypointPurpose; label: string };

/** MOC bereitet einen Auftrag vor. Für einfache Direkttransporte genügen Fall-ID + Organisation. */
export function NewTransport() {
  const router = useRouter();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [orgId, setOrgId] = useState("");
  const [caseId, setCaseId] = useState("");
  const [kind, setKind] = useState<"PATIENT" | "CREW_ONLY">("PATIENT");
  const [ctx, setCtx] = useState<OrderContext | "">("");
  const [callSign, setCallSign] = useState("");
  const [phone, setPhone] = useState("");
  const [pickup, setPickup] = useState("");
  const [destination, setDestination] = useState("");
  const [info, setInfo] = useState("");
  const [wps, setWps] = useState<Wp[]>([]);
  const [createLink, setCreateLink] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; reference: string; link: { path: string } | null } | null>(null);

  useEffect(() => {
    fetch("/api/gt/organizations").then((r) => r.json()).then((j) => setOrgs(j.organizations ?? [])).catch(() => setErr("Organisationen konnten nicht geladen werden"));
  }, []);
  const org = orgs.find((o) => o.id === orgId);

  const submit = async () => {
    setErr(null);
    try {
      const r = (await mocPost("/api/gt/transports", { organizationId: orgId, caseId, kind, orderContext: ctx || undefined, callSign, phone, pickup, destination, info, waypoints: wps.filter((w) => w.label.trim()), createLink })) as typeof result;
      setResult(r);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  if (result) {
    const url = result.link ? `${location.origin}${result.link.path}` : null;
    return (
      <div className="mx-auto max-w-2xl space-y-3 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800">
        <h1 className="text-xl font-bold">Auftrag {result.reference} vorbereitet</h1>
        {url && (
          <>
            <p className="text-sm">Auftrags-Link für die Besatzung (wird nur jetzt angezeigt, 14 Tage gültig, nur für diesen Transport). Die Besatzung benötigt kein Konto.</p>
            <input readOnly className={inputCls} value={url} onFocus={(e) => e.target.select()} />
            <Btn onClick={() => navigator.clipboard?.writeText(url)}>Link kopieren</Btn>
          </>
        )}
        <div className="flex gap-3 pt-2">
          <Btn variant="primary" onClick={() => router.push(`/bodentransporte/${result.id}`)}>Zum Auftrag</Btn>
          <Link href="/bodentransporte" className="self-center underline">Zur Live-Übersicht</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold">Transportauftrag vorbereiten</h1>
      {err && <p className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200">{err}</p>}
      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800">
        <Field label="Fall-ID (Pflicht)" hint="Übergeordnete Referenz; mehrere Aufträge je Fall möglich. Es wird keine Patientenakte angelegt."><input className={inputCls + " uppercase"} value={caseId} onChange={(e) => setCaseId(e.target.value)} placeholder="DRK-2026-12345" /></Field>
        <Field label="Transportpartner (Pflicht)">
          <select className={inputCls} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">– wählen –</option>
            {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}{o.parent ? ` (${o.parent.name})` : ""}</option>)}
          </select>
        </Field>
        <Field label="Art"><select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="PATIENT">Patiententransport</option><option value="CREW_ONLY">Reiner Crew-Transfer</option></select></Field>
        <Field label="Kontext (optional)"><select className={inputCls} value={ctx} onChange={(e) => setCtx(e.target.value as OrderContext)}><option value="">–</option>{ORDER_CONTEXTS.map((c) => <option key={c} value={c}>{ORDER_CONTEXT_LABELS[c]}</option>)}</select></Field>
        <Field label="Fahrzeug (optional)">
          <input className={inputCls} list="vehicles" value={callSign} onChange={(e) => { setCallSign(e.target.value); const v = org?.gtVehicles.find((x) => x.callSign === e.target.value); if (v?.defaultPhone) setPhone(v.defaultPhone); }} />
          <datalist id="vehicles">{org?.gtVehicles.map((v) => <option key={v.id} value={v.callSign} />)}</datalist>
        </Field>
        <Field label="Telefon der Besatzung (optional)"><input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Patientenabholort (optional)"><input className={inputCls} value={pickup} onChange={(e) => setPickup(e.target.value)} /></Field>
        <Field label="Patientenziel (optional)"><input className={inputCls} value={destination} onChange={(e) => setDestination(e.target.value)} /></Field>
        <div className="sm:col-span-2"><Field label="Weitere Transportinformationen (optional, keine medizinischen Details)"><textarea className={inputCls + " min-h-20 py-2"} value={info} onChange={(e) => setInfo(e.target.value)} maxLength={1000} /></Field></div>
      </section>
      <details className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <summary className="cursor-pointer font-semibold">Erweitert: Wegpunkte / Zwischenstopps / Übernachtungen ({wps.length})</summary>
        <p className="mt-1 text-sm text-slate-500">Bei gewöhnlichen Direkttransporten nicht erforderlich.</p>
        <div className="mt-2 space-y-2">
          {wps.map((w, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[10rem_12rem_1fr_auto]">
              <select className={inputCls} value={w.kind} onChange={(e) => setWps(wps.map((x, j) => (j === i ? { ...x, kind: e.target.value as WaypointKind } : x)))}>{WAYPOINT_KINDS.map((k) => <option key={k} value={k}>{WAYPOINT_KIND_LABELS[k]}</option>)}</select>
              <select className={inputCls} value={w.purpose ?? ""} onChange={(e) => setWps(wps.map((x, j) => (j === i ? { ...x, purpose: (e.target.value || undefined) as WaypointPurpose } : x)))}><option value="">Zweck –</option>{WAYPOINT_PURPOSES.map((k) => <option key={k} value={k}>{WAYPOINT_PURPOSE_LABELS[k]}</option>)}</select>
              <input className={inputCls} value={w.label} placeholder="Bezeichnung" onChange={(e) => setWps(wps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <Btn variant="ghost" onClick={() => setWps(wps.filter((_, j) => j !== i))}>Entfernen</Btn>
            </div>
          ))}
          <Btn onClick={() => setWps([...wps, { kind: "AIRPORT", label: "" }])}>+ Wegpunkt</Btn>
        </div>
      </details>
      <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={createLink} onChange={(e) => setCreateLink(e.target.checked)} /> Auftrags-Link für die Besatzung erzeugen</label>
      <Btn variant="primary" disabled={!orgId || caseId.trim().length < 3} onClick={submit}>Auftrag anlegen</Btn>
    </div>
  );
}
