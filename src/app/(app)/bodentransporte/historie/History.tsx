"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { TransportSummary } from "@/lib/gt/dto";
import { CLOSING_CATEGORY_LABELS, TRANSPORT_KIND_LABELS } from "@/lib/gt/domain/catalog";
import { fmtDateTime, fmtDuration } from "@/lib/gt/domain/time";
import { Btn, inputCls } from "@/components/gt/ui";

type Sort = "closed" | "case" | "km" | "duration";

/** Historie vollständig abgeschlossener Transporte – Suche, Filter, Sortierung, Export. */
export function History() {
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [org, setOrg] = useState("");
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<TransportSummary[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [sort, setSort] = useState<Sort>("closed");
  const params = useMemo(() => new URLSearchParams({ scope: "history", ...(q ? { q } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}), ...(org ? { org } : {}) }).toString(), [q, from, to, org]);
  const load = useCallback(async () => {
    const r = await fetch(`/api/gt/transports?${params}`, { cache: "no-store" });
    const j = await r.json();
    setItems(j.transports ?? []);
    setTruncated(!!j.truncated);
  }, [params]);
  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => {
    fetch("/api/gt/organizations").then((r) => r.json()).then((j) => setOrgs(j.organizations ?? [])).catch(() => {});
  }, []);
  const dur = (t: TransportSummary) => (t.startedAt && t.endedAt ? Date.parse(t.endedAt) - Date.parse(t.startedAt) : -1);
  const sorted = useMemo(() => {
    const l = [...(items ?? [])];
    if (sort === "case") l.sort((a, b) => a.caseId.localeCompare(b.caseId));
    if (sort === "km") l.sort((a, b) => (b.totalKm ?? -1) - (a.totalKm ?? -1));
    if (sort === "duration") l.sort((a, b) => dur(b) - dur(a));
    return l;
  }, [items, sort]);
  const exportQs = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}), ...(org ? { org } : {}) }).toString();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <h1 className="mr-4 text-2xl font-bold">Historie Bodentransporte</h1>
        <input className={inputCls + " w-56"} placeholder="Fall-ID, Referenz, Fahrzeug" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="text-xs">von<input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs">bis<input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <select className={inputCls + " w-56"} value={org} onChange={(e) => setOrg(e.target.value)}><option value="">Alle Organisationen</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <select className={inputCls + " w-44"} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sortierung"><option value="closed">Neueste zuerst</option><option value="case">Fall-ID</option><option value="km">Kilometer</option><option value="duration">Auftragsdauer</option></select>
        <a href={`/api/gt/history/export?${exportQs}`} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600">CSV-Export (gefiltert)</a>
      </div>
      <p className="text-xs text-slate-500">Enthält keine Standortkoordinaten. Auftragsdauer = gesamte verstrichene Zeit inkl. Übernachtungen/Unterbrechungen, keine reine Fahrzeit.</p>
      {truncated && <p className="text-sm text-amber-700">Es werden die neuesten 300 Treffer angezeigt – bitte Filter eingrenzen.</p>}
      {!items ? <p>Lade …</p> : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-900"><tr><th className="p-2">Fall-ID</th><th>Referenz</th><th>Organisation / Fahrzeug</th><th>Art</th><th>Ergebnis</th><th>Beginn</th><th>Ende</th><th>Dauer</th><th>km</th><th>Abschlussmeldung</th></tr></thead>
            <tbody>
              {sorted.map((t) => (
                <tr key={t.id} className="border-t border-slate-100 dark:border-slate-700">
                  <td className="p-2 font-semibold"><Link className="underline" href={`/bodentransporte/${t.id}`}>{t.caseId}</Link></td>
                  <td>{t.reference}</td>
                  <td>{t.organization.name} · {t.callSign}</td>
                  <td>{TRANSPORT_KIND_LABELS[t.kind]}</td>
                  <td>{t.lifecycle === "CANCELLED" ? "storniert" : "abgeschlossen"}</td>
                  <td>{t.startedAt ? fmtDateTime(t.startedAt) : "–"}</td>
                  <td>{t.endedAt ? fmtDateTime(t.endedAt) : "–"}</td>
                  <td>{dur(t) >= 0 ? fmtDuration(dur(t)) : "–"}</td>
                  <td>{t.totalKm ?? "–"}</td>
                  <td>{t.closingReport ? CLOSING_CATEGORY_LABELS[t.closingReport.category] : "–"}</td>
                </tr>
              ))}
              {sorted.length === 0 && <tr><td colSpan={10} className="p-6 text-center text-slate-500">Keine Treffer.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <Btn variant="ghost" onClick={() => void load()}>Aktualisieren</Btn>
    </div>
  );
}
