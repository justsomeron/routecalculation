"use client";

import { useEffect, useState } from "react";
import type { WarningThresholds } from "@/lib/gt/domain/warnings";
import type { LocationSettings } from "@/lib/gt/domain/locationPolicy";
import { mocPost } from "@/lib/gt/client/live";
import { Btn, Field, inputCls } from "@/components/gt/ui";

type S = { popupSeconds: number; thresholds: WarningThresholds; location: LocationSettings; externalChannelsEnabled: boolean; patientDocsUrl: string | null };

const TH: [keyof WarningThresholds, string][] = [
  ["approachMin", "Lange Anfahrt (Status 3, min, ohne geplante Unterbrechungen)"],
  ["waitMin", "Lange Wartezeit am Abholort (Status 4, min)"],
  ["transportMin", "Lange Transportdauer (Status 7, min)"],
  ["handoverMin", "Patientenübergabe ausstehend (Status 8, min)"],
  ["status2Min", "Status 2 ausstehend nach Status 1 (min)"],
  ["etaGraceMin", "ETA überschritten nach (min)"],
  ["resumeGraceMin", "Geplante Weiterfahrt überschritten nach (min)"],
  ["kmConfirmAbove", "Gesamtkilometer: Bestätigung verlangen ab (km)"],
];
const LOC: [keyof LocationSettings, string, string?][] = [
  ["onceVisibleMinutes", "Sichtbarkeit einmaliger Standort (min)", "Standard 15, technische Obergrenze 60 – rechtlich freigegebene Grenze beachten"],
  ["requestPendingMinutes", "Gültigkeit unbeantworteter Anfrage (min)"],
  ["maxRequestsPerWindow", "Max. Anfragen je Transport im Zeitfenster"],
  ["requestWindowMinutes", "Zeitfenster (min)"],
  ["minRequestGapMinutes", "Mindestabstand zwischen Anfragen (min)"],
  ["liveMaxHours", "Max. Dauer einer Live-Freigabe (h)", "Obergrenze 24 h"],
  ["liveDelayedSeconds", "Live-Position gilt als verzögert ab (s)"],
  ["liveLostSeconds", "Live-Position wird gelöscht nach (s ohne Aktualisierung)"],
];

export function GtSettingsClient() {
  const [s, setS] = useState<S | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/admin/gt-settings").then((r) => r.json()).then((j) => setS(j.settings)).catch(() => setMsg("Laden fehlgeschlagen"));
  }, []);
  if (!s) return <p>{msg ?? "Lade …"}</p>;
  const save = async () => {
    try {
      const r = (await mocPost("/api/admin/gt-settings", { ...s, patientDocsUrl: s.patientDocsUrl ?? "" }, "PUT")) as { settings: S };
      setS(r.settings);
      setMsg("Gespeichert (protokolliert).");
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">Einstellungen Bodentransport</h1>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="font-bold">Benachrichtigungen</h2>
        <Field label="Anzeigedauer regulärer Popups (Sekunden)"><input type="number" className={inputCls + " w-32"} value={s.popupSeconds} onChange={(e) => setS({ ...s, popupSeconds: Number(e.target.value) })} /></Field>
        <p className="text-xs text-slate-500">Notfallmeldungen bleiben immer bis zur ausdrücklichen Kenntnisnahme sichtbar. Ton/Lautstärke stellt jeder Arbeitsplatz selbst ein.</p>
      </section>
      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="font-bold sm:col-span-2">Warnschwellen (organisatorische Hinweise, keine Zwischenfälle)</h2>
        {TH.map(([k, l]) => <Field key={k} label={l}><input type="number" className={inputCls} value={s.thresholds[k]} onChange={(e) => setS({ ...s, thresholds: { ...s.thresholds, [k]: Number(e.target.value) } })} /></Field>)}
      </section>
      <section className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="font-bold sm:col-span-2">Standortfunktionen (Datenschutz)</h2>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={s.location.liveEnabled} onChange={(e) => setS({ ...s, location: { ...s.location, liveEnabled: e.target.checked } })} /> Freiwillige Live-Standortfreigabe verfügbar</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={s.location.onceEnabled} onChange={(e) => setS({ ...s, location: { ...s.location, onceEnabled: e.target.checked } })} /> Einmalige Standortanfragen verfügbar</label>
        <p className="text-xs text-slate-500 sm:col-span-2">Deaktivieren wirkt sofort: laufende Freigaben enden, vorhandene Positionen werden gelöscht.</p>
        {LOC.map(([k, l, h]) => <Field key={k} label={l} hint={h}><input type="number" className={inputCls} value={Number(s.location[k])} onChange={(e) => setS({ ...s, location: { ...s.location, [k]: Number(e.target.value) } })} /></Field>)}
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="font-bold">Alternative Kanäle</h2>
        <label className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={s.externalChannelsEnabled} disabled onChange={() => {}} /> E-Mail/SMS/WhatsApp-Eingang (noch nicht produktiv angebunden – siehe docs/bodentransport/KANAELE.md)</label>
      </section>
      <div className="flex items-center gap-3"><Btn variant="primary" onClick={save}>Speichern</Btn>{msg && <span className="text-sm">{msg}</span>}</div>
    </div>
  );
}
