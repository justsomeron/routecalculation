"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import type { TransportDetail } from "@/lib/gt/dto";
import {
  CHANNEL_LABELS, CLOSING_CATEGORIES, CLOSING_CATEGORY_LABELS, INTERRUPTION_REASON_LABELS, ORDER_CONTEXT_LABELS, PHASE_LABELS, REGULAR_SEQUENCE,
  STATUS_LABELS, TRANSPORT_KIND_LABELS, WAYPOINT_KIND_LABELS, WAYPOINT_PURPOSE_LABELS, type Channel, type ClosingCategory, type StatusCode,
} from "@/lib/gt/domain/catalog";
import { fmtDateTime, fmtDuration, fmtTime } from "@/lib/gt/domain/time";
import { describeEntry, REQUEST_STATE_LABELS } from "@/lib/gt/describe";
import { ackEvents, mocEvent, mocPost } from "@/lib/gt/client/live";
import { Btn, ClockPicker, EventTimeField, Field, Modal, StatusBadge, inputCls, useNow } from "@/components/gt/ui";
import { Tag } from "../LiveDashboard";

const TransportMap = dynamic(() => import("@/components/gt/TransportMap").then((m) => m.TransportMap), { ssr: false });

const LIFECYCLE: Record<string, string> = {
  PREPARED: "Vorbereitet",
  ACTIVE: "Laufend",
  ENDED_INCOMPLETE: "Fahrt beendet – Abschluss unvollständig",
  COMPLETED: "Vollständig abgeschlossen",
  CANCELLED: "Storniert",
};

type Dialog = "status" | "message" | "note" | "eta" | "request" | "cancel" | "km" | "closing" | "emergency" | "link" | null;

export function TransportDetailView({ id, tileUrl, attribution }: { id: string; tileUrl: string; attribution: string }) {
  const now = useNow(1000);
  const [d, setD] = useState<TransportDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [linkPath, setLinkPath] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/gt/transports/${id}`, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return setErr((j as { error?: string }).error ?? "Fehler");
    setD(j as TransportDetail);
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const es = new EventSource("/api/gt/stream");
    const on = (ev: MessageEvent) => {
      try {
        if (JSON.parse(ev.data).transportId === id) void load();
      } catch {}
    };
    for (const k of ["transport", "ack", "message", "emergency"]) es.addEventListener(k, on as EventListener);
    const t = setInterval(() => void load(), 30_000);
    return () => { es.close(); clearInterval(t); };
  }, [id, load]);

  const send = async (events: ReturnType<typeof mocEvent>[]) => {
    try {
      const r = (await mocPost(`/api/gt/transports/${id}/events`, { events })) as { results: { result: string; error?: string }[] };
      const bad = r.results.find((x) => x.result === "rejected");
      if (bad) throw new Error(bad.error);
      setDialog(null);
      void load();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  if (err) return <p className="text-red-700">{err}</p>;
  if (!d) return <p className="text-slate-500">Lade …</p>;
  const t = d.summary;
  const s = d.state;
  const closed = s.lifecycle === "COMPLETED" || s.lifecycle === "CANCELLED";
  const unacked = [...t.unackedMessageIds, ...t.emergencies.filter((e) => !e.acks.length).map((e) => e.eventId)];
  const pendingReq = d.locationRequests.find((r) => ["SENT", "SEEN", "ACCEPTED", "FULFILLED"].includes(r.status));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={closed ? "/bodentransporte/historie" : "/bodentransporte"} className="text-sm underline">← {closed ? "Historie" : "Live-Übersicht"}</Link>
        <h1 className="text-2xl font-bold">{t.caseId}</h1>
        <span className="text-slate-500">{t.reference}</span>
        <StatusBadge status={t.status} />
        <Tag tone={closed ? "green" : s.lifecycle === "ENDED_INCOMPLETE" ? "amber" : "blue"}>{LIFECYCLE[s.lifecycle]}</Tag>
        {!t.verified && <Tag tone="amber">Selbstanmeldung – nicht bestätigt</Tag>}
        <div className="ml-auto flex flex-wrap gap-2">
          {unacked.length > 0 && <Btn variant="primary" onClick={async () => { await ackEvents(unacked).catch((e) => alert(e.message)); void load(); }}>Alle {unacked.length} zur Kenntnis nehmen</Btn>}
          <a className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600" href={`/api/gt/transports/${id}/export?format=csv`}>Export CSV</a>
          <a className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold dark:border-slate-600" href={`/api/gt/transports/${id}/export?format=json`}>Export JSON</a>
        </div>
      </div>

      {t.emergencies.map((e) => (
        <div key={e.emergencyId} className="rounded-xl border-4 border-red-700 bg-red-50 p-3 dark:bg-red-950">
          <div className="text-lg font-black text-red-800 dark:text-red-200">⚠ Notfall / außerplanmäßige Zieländerung</div>
          <div className="grid gap-1 text-sm sm:grid-cols-2">
            <div><b>Beschreibung:</b> {e.description}</div>
            <div><b>Status bei Meldung:</b> {e.statusAtEmergency ?? "–"}</div>
            <div><b>Ursprüngliches Ziel:</b> {e.originalDestination?.label ?? "nicht dokumentiert"}</div>
            <div><b>Neues Zielkrankenhaus:</b> {e.newDestination ?? <b className="text-red-700">noch offen</b>}</div>
            <div><b>Ereignis:</b> {fmtDateTime(e.occurredAt)} · <b>Eingang:</b> {fmtDateTime(e.receivedAt)}</div>
            <div><b>Von:</b> {e.actorLabel} ({CHANNEL_LABELS[e.channel as Channel] ?? e.channel})</div>
            <div className="sm:col-span-2"><b>Kenntnisnahme:</b> {e.acks.length ? e.acks.map((a) => `${a.userName} (${fmtDateTime(a.at)})`).join(", ") : <b className="text-red-700">ausstehend</b>}</div>
          </div>
          {e.updates.length > 0 && <ul className="mt-2 list-disc pl-5 text-sm">{e.updates.map((u) => <li key={u.eventId}>{fmtTime(u.occurredAt)} – {describeEntry({ type: "EMERGENCY_UPDATE", payload: u })} ({u.actorLabel})</li>)}</ul>}
          <div className="mt-2 flex flex-wrap gap-2">
            {!e.acks.length && <Btn variant="primary" onClick={async () => { await ackEvents([e.eventId]); void load(); }}>Kenntnis genommen</Btn>}
            <EmergencyUpdateInline onSend={(p) => send([mocEvent("EMERGENCY_UPDATE", { emergencyId: e.emergencyId, ...p })])} />
          </div>
        </div>
      ))}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Stammdaten & Lage */}
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-base font-bold">Auftrag</h2>
          <Row k="Transportpartner" v={<>{t.organization.name}{t.organization.parentName && <span className="text-slate-500"> ({t.organization.parentName})</span>}</>} />
          <Row k="Fahrzeug" v={t.callSign ?? "–"} />
          <Row k="Telefon" v={t.phone ? <a className="underline" href={`tel:${t.phone}`}>{t.phone}</a> : "–"} />
          <Row k="Art" v={TRANSPORT_KIND_LABELS[t.kind]} />
          {t.orderContext && <Row k="Kontext" v={ORDER_CONTEXT_LABELS[t.orderContext]} />}
          <Row k="Abholort" v={s.pickup ?? "–"} />
          <Row k="Patientenziel" v={s.destination ?? "–"} />
          {s.info && <Row k="Info" v={s.info} />}
          <Row k="Angelegt über" v={t.createdVia === "MOC" ? "MOC (vorbereitet)" : t.createdVia === "ORG_LINK" ? "Selbstanmeldung (Organisations-Link)" : t.createdVia} />
          <Row k="Geräte mit Zugang" v={String(d.activeDevices)} />
          <h2 className="pt-2 text-base font-bold">Aktuelle Lage</h2>
          <Row k="Status" v={t.status ? `${t.status} – ${STATUS_LABELS[t.status as StatusCode]} seit ${t.statusAt ? fmtDateTime(t.statusAt) : "?"}` : "–"} />
          {t.statusAt && <Row k="Verweildauer" v={fmtDuration(now - Date.parse(t.statusAt))} />}
          <Row k="Phase" v={t.interruption ? `⏸ ${INTERRUPTION_REASON_LABELS[t.interruption.reason]} seit ${fmtDateTime(t.interruption.startedAt)}` : t.phase ? PHASE_LABELS[t.phase.phase] : "nicht angegeben"} />
          {t.interruption?.expectedResumeAt && <Row k="Geplante Weiterfahrt" v={fmtDateTime(t.interruption.expectedResumeAt)} />}
          <Row k="Nächstes Ziel" v={t.nextDestination?.label ?? "unbekannt"} />
          <Row k="ETA" v={t.eta?.state === "ACTIVE" ? `${fmtDateTime(t.eta.etaAt)} (${t.eta.target.label})` : t.eta ? `${fmtTime(t.eta.etaAt)} – ${etaState(t.eta.state)}` : "–"} />
          <Row k="Auftragsdauer gesamt" v={t.startedAt ? fmtDuration((t.endedAt ? Date.parse(t.endedAt) : now) - Date.parse(t.startedAt)) + " (inkl. Unterbrechungen)" : "–"} />
          <Row k="Abschlussmeldung" v={s.closingReport ? `${CLOSING_CATEGORY_LABELS[s.closingReport.category]}${s.closingReport.text ? ` – ${s.closingReport.text}` : ""}` : "–"} />
          <Row k="Gesamtkilometer" v={s.totalKm ? `${s.totalKm.km} km${s.totalKm.confirmedImplausible ? " (als ungewöhnlich bestätigt)" : ""}` : "–"} />
          {s.missing.length > 0 && <Row k="Ausstehend" v={<b className="text-amber-700">{s.missing.join(", ")}</b>} />}
          {t.warnings.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{t.warnings.map((w) => <Tag key={w.code} tone="amber">⚑ {w.text}</Tag>)}</div>}
        </section>

        {/* Aktionen + Standort */}
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-base font-bold">MOC-Aktionen</h2>
          <div className="grid grid-cols-2 gap-2">
            <Btn onClick={() => setDialog("status")} disabled={closed}>Status erfassen</Btn>
            <Btn onClick={() => setDialog("message")}>Mitteilung erfassen</Btn>
            <Btn onClick={() => setDialog("eta")} disabled={closed}>ETA erfassen</Btn>
            <Btn onClick={() => setDialog("note")}>Interner Vermerk</Btn>
            <Btn onClick={() => setDialog("closing")}>Abschlussmeldung</Btn>
            <Btn onClick={() => setDialog("km")}>Gesamtkilometer</Btn>
            {!t.verified && <Btn onClick={() => send([mocEvent("VERIFIED", {})])}>Zuordnung bestätigen</Btn>}
            {!closed && <Btn onClick={async () => { try { const r = (await mocPost(`/api/gt/transports/${id}/links`, {})) as { path: string }; setLinkPath(r.path); setDialog("link"); } catch (e) { alert((e as Error).message); } }}>Auftrags-Link erzeugen</Btn>}
            {!closed && <Btn variant="emergency" onClick={() => setDialog("emergency")}>Notfall stellvertretend</Btn>}
            {!closed && <Btn variant="danger" onClick={() => setDialog("cancel")}>Stornieren</Btn>}
          </div>
          <h2 className="pt-2 text-base font-bold">Standort</h2>
          <p className="text-sm">Live-Freigabe: <b>{t.locationSharing.active ? `aktiv seit ${fmtTime(t.locationSharing.since!)}` : "nicht erteilt"}</b> <span className="text-xs text-slate-500">(nur durch die Besatzung aktivierbar)</span></p>
          {!closed && (
            pendingReq ? (
              <div className="rounded-lg bg-sky-50 p-2 text-sm dark:bg-sky-950">
                Einmalige Anfrage: <b>{REQUEST_STATE_LABELS[pendingReq.status]}</b>{pendingReq.status !== "FULFILLED" ? ` · gültig bis ${fmtTime(pendingReq.expiresAt)}` : pendingReq.visibleUntil ? ` · sichtbar bis ${fmtTime(pendingReq.visibleUntil)} (±${pendingReq.accuracyM} m)` : ""}
                <div className="mt-1"><Btn className="min-h-9 text-sm" onClick={async () => { await mocPost(`/api/gt/transports/${id}/location-requests/${pendingReq.id}`, undefined, "DELETE").catch((e) => alert(e.message)); void load(); }}>{pendingReq.status === "FULFILLED" ? "Anzeige beenden" : "Anfrage stornieren"}</Btn></div>
              </div>
            ) : (
              <Btn onClick={() => setDialog("request")}>📍 Einmaligen Standort anfragen</Btn>
            )
          )}
          {t.locations.length > 0 && <div className="h-64"><TransportMap transports={[t]} now={now} tileUrl={tileUrl} attribution={attribution} /></div>}
          {d.locationRequests.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer">Anfrageverlauf ({d.locationRequests.length})</summary>
              <ul className="mt-1 space-y-1">{d.locationRequests.map((r) => <li key={r.id}>{fmtDateTime(r.createdAt)} · {REQUEST_STATE_LABELS[r.status]} · {r.requestedByName}{r.reason ? ` – ${r.reason}` : ""}{r.failReason ? ` (${r.failReason})` : ""}</li>)}</ul>
            </details>
          )}
          {d.links.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer">Auftrags-Links ({d.links.length})</summary>
              <ul className="mt-1 space-y-1">{d.links.map((l) => <li key={l.id}>{fmtDateTime(l.createdAt)} · {l.useCount}× genutzt · {l.revokedAt ? "widerrufen" : l.expiresAt ? `gültig bis ${fmtDateTime(l.expiresAt)}` : "unbefristet"} {!l.revokedAt && <button type="button" className="underline" onClick={async () => { await mocPost(`/api/gt/access-links/${l.id}?devices=1`, undefined, "DELETE"); void load(); }}>widerrufen (inkl. Geräte)</button>}</li>)}</ul>
            </details>
          )}
        </section>

        {/* Mitteilungen */}
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="text-base font-bold">Mitteilungen ({s.messages.length})</h2>
          {s.messages.length === 0 && <p className="text-slate-500">Keine Mitteilungen.</p>}
          {s.messages.map((m) => {
            const acks = d.acks[m.eventId] ?? [];
            return (
              <div key={m.eventId} className={`rounded-lg border p-2 ${m.voided ? "opacity-50 line-through" : ""} ${m.actorKind !== "MOC" && !acks.length ? "border-red-400" : "border-slate-200 dark:border-slate-700"}`}>
                <div className="text-xs text-slate-500">{fmtDateTime(m.occurredAt)}{m.late ? ` · eingegangen ${fmtDateTime(m.receivedAt)}` : ""} · {m.relatedStatus ? `Status ${m.relatedStatus}` : "ohne Status"} · {m.actorLabel} · {CHANNEL_LABELS[m.channel as Channel] ?? m.channel}{m.corrected ? " · korrigiert" : ""}</div>
                <div>{m.text}</div>
                {m.originalText && <div className="text-xs text-slate-500">ursprünglich: „{m.originalText}“</div>}
                {m.actorKind !== "MOC" && (acks.length ? <div className="text-xs text-emerald-700">✓ {acks.map((a) => `${a.userName} ${fmtTime(a.at)}`).join(", ")}</div> : <button type="button" className="text-xs font-semibold text-red-700 underline" onClick={async () => { await ackEvents([m.eventId]); void load(); }}>zur Kenntnis nehmen</button>)}
              </div>
            );
          })}
          {s.internalNotes.length > 0 && (
            <>
              <h3 className="pt-2 font-bold">Interne Vermerke (nur MOC)</h3>
              {s.internalNotes.map((n) => <div key={n.eventId} className="rounded-lg bg-yellow-50 p-2 dark:bg-yellow-950"><div className="text-xs text-slate-500">{fmtDateTime(n.occurredAt)} · {n.actorLabel}</div>{n.text}</div>)}
            </>
          )}
        </section>
      </div>

      {/* Wegpunkte, Unterbrechungen, ETA-Historie */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="mb-2 text-base font-bold">Wegpunkte</h2>
          {s.waypoints.length === 0 ? <p className="text-slate-500">Keine (bei Direkttransporten nicht erforderlich).</p> : (
            <ol className="space-y-1">{s.waypoints.map((w) => <li key={w.waypointId} className={w.removed ? "line-through opacity-50" : ""}><b>{w.label}</b> · {WAYPOINT_KIND_LABELS[w.kind]}{w.purpose ? ` · ${WAYPOINT_PURPOSE_LABELS[w.purpose]}` : ""}<br /><span className="text-xs text-slate-500">{w.plannedArrival ? `geplant ${fmtDateTime(w.plannedArrival)} · ` : ""}{w.actualArrival ? `an ${fmtDateTime(w.actualArrival)}` : "noch nicht erreicht"}{w.actualDeparture ? ` · ab ${fmtDateTime(w.actualDeparture)}` : ""}</span></li>)}</ol>
          )}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="mb-2 text-base font-bold">Unterbrechungen / Übernachtungen</h2>
          {s.interruptions.length === 0 ? <p className="text-slate-500">Keine.</p> : (
            <ul className="space-y-1">{s.interruptions.map((i) => <li key={i.interruptionId}><b>{INTERRUPTION_REASON_LABELS[i.reason]}</b>{i.place?.label ? ` – ${i.place.label}` : ""}<br /><span className="text-xs text-slate-500">{fmtDateTime(i.startedAt)} → {i.endedAt ? fmtDateTime(i.endedAt) : "andauernd"}{i.endedAt ? ` (${fmtDuration(Date.parse(i.endedAt) - Date.parse(i.startedAt))})` : ""}{i.expectedResumeAt ? ` · geplant bis ${fmtDateTime(i.expectedResumeAt)}` : ""}</span></li>)}</ul>
          )}
        </section>
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
          <h2 className="mb-2 text-base font-bold">ETA-Verlauf</h2>
          {s.etaHistory.length === 0 ? <p className="text-slate-500">Keine ETA angegeben.</p> : (
            <ul className="space-y-1">{s.etaHistory.slice().reverse().map((e) => <li key={e.eventId}>{fmtDateTime(e.etaAt)} – {e.target.label} <span className="text-xs text-slate-500">(gemeldet {fmtTime(e.receivedAt)}, {etaState(e.state)})</span></li>)}</ul>
          )}
        </section>
      </div>

      {/* Verlauf */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800">
        <h2 className="mb-2 text-base font-bold">Vollständiger Verlauf (chronologisch nach Ereigniszeit, Berlin)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-500"><tr><th className="py-1 pr-3">Ereigniszeit</th><th className="pr-3">Eingang</th><th className="pr-3">Eintrag</th><th className="pr-3">Von / Kanal</th></tr></thead>
            <tbody>
              {s.timeline.map((e) => {
                const late = e.late;
                return (
                  <tr key={e.eventId} className={`border-t border-slate-100 align-top dark:border-slate-700 ${e.voided ? "line-through opacity-50" : ""} ${e.type === "EMERGENCY" ? "bg-red-50 dark:bg-red-950" : ""}`}>
                    <td className="whitespace-nowrap py-1 pr-3">{fmtDateTime(e.occurredAt)}</td>
                    <td className={`whitespace-nowrap pr-3 ${late ? "font-semibold text-amber-700" : "text-slate-500"}`}>{late ? `${fmtDateTime(e.receivedAt)} (verspätet)` : fmtTime(e.receivedAt)}</td>
                    <td className="pr-3">{describeEntry(e)}{e.corrected && <Tag>korrigiert</Tag>}</td>
                    <td className="pr-3 text-slate-500">{e.actorLabel} · {CHANNEL_LABELS[e.channel as Channel] ?? e.channel}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {s.corrections.length > 0 && (
          <>
            <h3 className="mb-1 mt-4 font-bold">Korrekturhistorie</h3>
            <ul className="space-y-1 text-sm">{s.corrections.map((c, i) => <li key={c.eventId + i}>{fmtDateTime(c.at)} · {c.actorLabel}: <b>{c.field}</b> {fmtVal(c.oldValue)} → {fmtVal(c.newValue)}{c.reason ? ` (${c.reason})` : ""}</li>)}</ul>
          </>
        )}
      </section>

      {dialog === "status" && <StatusDialog kind={s.kind} onClose={() => setDialog(null)} onSend={(st, msg, time) => send([mocEvent("STATUS", { status: st }, time), ...(msg ? [mocEvent("MESSAGE", { text: msg }, time)] : [])])} />}
      {dialog === "message" && <TextDialog title="Mitteilung stellvertretend erfassen" hint="Für Meldungen, die z. B. telefonisch eingegangen sind (Kanal: MOC)." onClose={() => setDialog(null)} onSend={(text, time) => send([mocEvent("MESSAGE", { text }, time)])} withTime />}
      {dialog === "note" && <TextDialog title="Interner Vermerk (nicht für Transportpartner sichtbar)" onClose={() => setDialog(null)} onSend={(text) => send([mocEvent("INTERNAL_NOTE", { text })])} />}
      {dialog === "cancel" && <TextDialog title="Transport stornieren" hint="Grund ist Pflicht. Laufende Standortfreigaben enden sofort." onClose={() => setDialog(null)} onSend={(reason) => send([mocEvent("CANCEL", { reason })])} />}
      {dialog === "eta" && <EtaDialog current={t.eta?.target.label ?? t.nextDestination?.label ?? ""} onClose={() => setDialog(null)} onSend={(etaAt, label) => send([mocEvent("ETA", { etaAt, target: { label } })])} />}
      {dialog === "km" && <TextDialog title="Gesamtkilometer erfassen" numeric onClose={() => setDialog(null)} onSend={(km) => send([mocEvent("TOTAL_KM", { km: Number(km), confirmedImplausible: true })])} />}
      {dialog === "closing" && <ClosingDialog onClose={() => setDialog(null)} onSend={(category, text) => send([mocEvent("CLOSING_REPORT", category === "NONE" ? { category } : { category, text })])} />}
      {dialog === "emergency" && <EmergencyDialog onClose={() => setDialog(null)} onSend={(description, newDestination) => send([mocEvent("EMERGENCY", { emergencyId: "em-" + crypto.randomUUID().slice(0, 12), description, newDestination })])} />}
      {dialog === "request" && <TextDialog title="Einmaligen Standort anfragen" hint="Die Besatzung muss ausdrücklich zustimmen. Sie erhalten durch das Absenden noch keine Standortdaten. Grund optional, z. B. „Medical Crew findet den Treffpunkt nicht“." optional onClose={() => setDialog(null)} onSend={async (reason) => { try { await mocPost(`/api/gt/transports/${id}/location-requests`, { reason }); setDialog(null); void load(); } catch (e) { alert((e as Error).message); } }} />}
      {dialog === "link" && linkPath && (
        <Modal title="Auftrags-Link für die Besatzung" onClose={() => setDialog(null)}>
          <p className="mb-2 text-sm">Wird nur jetzt angezeigt. Gültig 14 Tage, nur für diesen Transport. Bitte über einen vertraulichen Weg weitergeben (z. B. Telefon/SMS an die Besatzung).</p>
          <input readOnly className={inputCls} value={`${location.origin}${linkPath}`} onFocus={(e) => e.target.select()} />
          <Btn className="mt-2" onClick={() => navigator.clipboard?.writeText(`${location.origin}${linkPath}`)}>Kopieren</Btn>
        </Modal>
      )}
    </div>
  );
}

const fmtVal = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) ? fmtDateTime(v) : v === null || v === undefined ? "–" : typeof v === "object" ? JSON.stringify(v) : String(v));

function etaState(s: string) {
  return { ACTIVE: "aktuell", REACHED: "erreicht", SUPERSEDED: "ersetzt", STALE_INTERRUPTION: "überholt (Unterbrechung)", STALE_EMERGENCY: "überholt (Zieländerung)", STALE_STATUS: "überholt (Statuswechsel)" }[s] ?? s;
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="grid grid-cols-[9rem_1fr] gap-2"><span className="text-slate-500">{k}</span><span>{v}</span></div>;
}

function StatusDialog({ kind, onClose, onSend }: { kind: string; onClose: () => void; onSend: (s: StatusCode, msg: string, time: Date | null) => void }) {
  const [st, setSt] = useState<StatusCode | null>(null);
  const [msg, setMsg] = useState("");
  const [time, setTime] = useState<Date | null>(null);
  return (
    <Modal title="Status stellvertretend erfassen" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-3 gap-2">{REGULAR_SEQUENCE.map((s) => <button key={s} type="button" onClick={() => setSt(s)} className={`min-h-14 rounded-lg border-2 ${st === s ? "border-red-700 bg-red-50 dark:bg-red-950" : "border-slate-300"}`}><b className="text-xl">{s}</b><br /><span className="text-xs">{STATUS_LABELS[s]}</span></button>)}</div>
        {kind === "CREW_ONLY" && <p className="text-xs text-slate-500">Reiner Crew-Transfer: regulär nur 3 und 2.</p>}
        <EventTimeField value={time} onChange={setTime} />
        <Field label="Mitteilung (optional)"><input className={inputCls} value={msg} onChange={(e) => setMsg(e.target.value)} /></Field>
        <p className="text-xs text-slate-500">Status 8 erfordert eine Abschlussmeldung, Status 2 die Gesamtkilometer – beides separat erfassbar.</p>
        <Btn variant="primary" disabled={!st} onClick={() => st && onSend(st, msg.trim(), time)}>Erfassen</Btn>
      </div>
    </Modal>
  );
}

function TextDialog({ title, hint, onClose, onSend, withTime, numeric, optional }: { title: string; hint?: string; onClose: () => void; onSend: (t: string, time: Date | null) => void; withTime?: boolean; numeric?: boolean; optional?: boolean }) {
  const [text, setText] = useState("");
  const [time, setTime] = useState<Date | null>(null);
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-3">
        {hint && <p className="text-sm text-slate-600 dark:text-slate-300">{hint}</p>}
        {numeric ? <input className={inputCls} inputMode="numeric" value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 5))} autoFocus /> : <textarea className={inputCls + " min-h-24 py-2"} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} autoFocus />}
        {withTime && <EventTimeField value={time} onChange={setTime} />}
        <Btn variant="primary" disabled={!optional && !text.trim()} onClick={() => onSend(text.trim(), time)}>Absenden</Btn>
      </div>
    </Modal>
  );
}

function EtaDialog({ current, onClose, onSend }: { current: string; onClose: () => void; onSend: (etaAt: string, label: string) => void }) {
  const [eta, setEta] = useState(() => new Date(Date.now() + 30 * 60_000));
  const [label, setLabel] = useState(current);
  return (
    <Modal title="ETA erfassen" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Ziel"><input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <ClockPicker label="ETA" value={eta} onChange={setEta} mode="future" />
        <Btn variant="primary" disabled={!label.trim()} onClick={() => onSend(eta.toISOString(), label.trim())}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function ClosingDialog({ onClose, onSend }: { onClose: () => void; onSend: (c: ClosingCategory, text?: string) => void }) {
  const [c, setC] = useState<ClosingCategory>("NONE");
  const [text, setText] = useState("");
  return (
    <Modal title="Abschlussmeldung erfassen" onClose={onClose}>
      <div className="space-y-2">
        {CLOSING_CATEGORIES.map((x) => <label key={x} className="flex items-center gap-2"><input type="radio" checked={c === x} onChange={() => setC(x)} /> {CLOSING_CATEGORY_LABELS[x]}</label>)}
        {c !== "NONE" && <textarea className={inputCls + " min-h-20 py-2"} value={text} onChange={(e) => setText(e.target.value)} placeholder="Kurze Beschreibung (Pflicht)" />}
        <Btn variant="primary" disabled={c !== "NONE" && text.trim().length < 3} onClick={() => onSend(c, text.trim() || undefined)}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function EmergencyDialog({ onClose, onSend }: { onClose: () => void; onSend: (d: string, dest: string | null) => void }) {
  const [desc, setDesc] = useState("");
  const [dest, setDest] = useState("");
  const [unknown, setUnknown] = useState(false);
  return (
    <Modal title="Notfall stellvertretend erfassen" onClose={onClose} tone="emergency">
      <div className="space-y-3">
        <p className="text-sm">Löst an allen MOC-Arbeitsplätzen den Notfallalarm aus.</p>
        <Field label="Beschreibung"><input className={inputCls} value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
        <Field label="Abweichendes Zielkrankenhaus"><input className={inputCls} value={dest} disabled={unknown} onChange={(e) => setDest(e.target.value)} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={unknown} onChange={(e) => setUnknown(e.target.checked)} /> noch nicht bekannt</label>
        <Btn variant="primary" disabled={desc.trim().length < 2 || (!unknown && !dest.trim())} onClick={() => onSend(desc.trim(), unknown ? null : dest.trim())}>Notfall erfassen</Btn>
      </div>
    </Modal>
  );
}

function EmergencyUpdateInline({ onSend }: { onSend: (p: { newDestination?: string; note?: string; resolved?: boolean }) => void }) {
  const [open, setOpen] = useState(false);
  const [dest, setDest] = useState("");
  const [note, setNote] = useState("");
  if (!open) return <Btn onClick={() => setOpen(true)}>Ergänzen / erledigen</Btn>;
  return (
    <div className="flex w-full flex-wrap items-end gap-2">
      <Field label="Neues Zielkrankenhaus"><input className={inputCls} value={dest} onChange={(e) => setDest(e.target.value)} /></Field>
      <Field label="Vermerk"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Btn disabled={!dest.trim() && !note.trim()} onClick={() => onSend({ newDestination: dest.trim() || undefined, note: note.trim() || undefined })}>Ergänzen</Btn>
      <Btn variant="primary" onClick={() => { if (confirm("Notfall operativ als erledigt markieren?")) onSend({ resolved: true, note: note.trim() || undefined }); }}>Als erledigt markieren</Btn>
    </div>
  );
}

