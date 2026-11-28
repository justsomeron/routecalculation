"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CLOSING_CATEGORIES, CLOSING_CATEGORY_LABELS, INTERRUPTION_REASONS, INTERRUPTION_REASON_LABELS, PHASES, PHASE_LABELS, PHASE_SUGGESTIONS,
  REGULAR_SEQUENCE, CREW_ONLY_STATUSES, STATUS_DESCRIPTIONS, STATUS_LABELS, WAYPOINT_KINDS, WAYPOINT_KIND_LABELS, WAYPOINT_PURPOSES,
  WAYPOINT_PURPOSE_LABELS, nextRegularStatus, type ClosingCategory, type InterruptionReason, type Phase, type StatusCode, type WaypointKind, type WaypointPurpose,
} from "@/lib/gt/domain/catalog";
import { CORRECTABLE_FIELDS, type EventType } from "@/lib/gt/domain/events";
import { checkKm, DEFAULT_THRESHOLDS } from "@/lib/gt/domain/warnings";
import { fmtDuration, fmtRelativeDay, fmtTime } from "@/lib/gt/domain/time";
import type { CrewTransportDto } from "@/lib/gt/dto";
import { describeEntry } from "@/lib/gt/describe";
import { cacheDto, cachedDto, crewFetch, discard, enqueue, flush, getAccess, getOutbox, removeAccess, updateAccessMeta, type OutboxItem } from "@/lib/gt/client/crewStore";
import { Btn, ClockPicker, EventTimeField, Field, Modal, StatusBadge, inputCls, useClientValue, useNow } from "@/components/gt/ui";
import { useRouter } from "next/navigation";
import { fmtDateTime } from "@/lib/gt/domain/time";

const TZ = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "Europe/Berlin";
const rid = (p: string) => `${p}-${crypto.randomUUID().slice(0, 12)}`;

type Sheet =
  | { kind: "status"; status: StatusCode }
  | { kind: "message" }
  | { kind: "eta" }
  | { kind: "interrupt" }
  | { kind: "resume" }
  | { kind: "emergency" }
  | { kind: "emergencyUpdate"; emergencyId: string }
  | { kind: "more" }
  | { kind: "phase" }
  | { kind: "waypoint" }
  | { kind: "correct" }
  | { kind: "details" }
  | { kind: "abort" }
  | { kind: "km" }
  | { kind: "closing" }
  | { kind: "liveInfo" }
  | null;

export function CrewTransport({ id, mocPhone }: { id: string; mocPhone: string | null }) {
  const now = useNow(1000);
  const [dto, setDto] = useState<CrewTransportDto | null>(null);
  const [cacheAt, setCacheAt] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [revoked, setNoAccess] = useState(false);
  const router = useRouter();
  const accessFlag = useClientValue(() => (getAccess(id) ? "1" : "0"));
  const noAccess = revoked || accessFlag === "0";
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const refreshOutbox = useCallback(() => setOutbox(getOutbox(id)), [id]);

  const load = useCallback(async () => {
    try {
      const d = (await crewFetch(id, "")) as CrewTransportDto;
      setDto(d);
      setCacheAt(null);
      setLoadError(null);
      setOnline(true);
      cacheDto(id, d);
      updateAccessMeta(id, { reference: d.reference, caseId: d.state.caseId ?? undefined, organizationName: d.organizationName });
    } catch (e) {
      const st = (e as { status?: number }).status;
      if (st === 401) setNoAccess(true);
      else {
        setOnline(false);
        setLoadError((e as Error).message);
        const c = cachedDto<CrewTransportDto>(id);
        if (c) {
          setDto((cur) => cur ?? c.dto);
          setCacheAt(c.at);
        }
      }
    }
  }, [id]);

  const sync = useCallback(async () => {
    const r = await flush(id);
    refreshOutbox();
    if (r.sent) await load();
  }, [id, load, refreshOutbox]);

  useEffect(() => {
    if (!getAccess(id)) return;
    // load() setzt Zustand erst nach dem asynchronen Abruf (kein synchrones setState)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load().then(() => { refreshOutbox(); return sync(); });
    const t1 = setInterval(() => document.visibilityState === "visible" && void load(), 10_000);
    const t2 = setInterval(() => void sync(), 5_000);
    const on = () => { setOnline(true); void sync(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && void load());
    return () => {
      clearInterval(t1);
      clearInterval(t2);
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [id, load, sync, refreshOutbox]);

  /** Mehrere Ereignisse gemeinsam einreihen und sofort senden. */
  const submit = useCallback(
    (items: { type: EventType; payload: unknown }[], occurredAt?: Date | null, okText = "Gespeichert") => {
      for (const it of items) {
        const r = enqueue(id, it.type, it.payload, occurredAt ?? undefined);
        if (!r.ok) {
          setToast("Nicht gespeichert: " + r.error);
          refreshOutbox();
          return false;
        }
      }
      refreshOutbox();
      setSheet(null);
      setToast(okText + " – wird übertragen …");
      void sync();
      return true;
    },
    [id, refreshOutbox, sync],
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  if (noAccess) {
    return (
      <div className="mx-auto max-w-md p-4">
        <h1 className="mb-2 text-xl font-bold">Kein Zugang auf diesem Gerät</h1>
        <p className="mb-4 text-slate-600 dark:text-slate-300">Dieser Transport ist auf diesem Gerät nicht (mehr) freigeschaltet. Bitte den Link des MOC bzw. Ihrer Organisation erneut öffnen.</p>
        <Link href="/t" className="font-semibold underline">Zur Übersicht</Link>
      </div>
    );
  }
  if (!dto) return <div className="p-6 text-center text-slate-500">{loadError ? `Keine Verbindung: ${loadError}` : "Lade Transport …"}</div>;

  const s = dto.state;
  const closed = s.lifecycle === "COMPLETED" || s.lifecycle === "CANCELLED";
  const ended = s.lifecycle === "ENDED_INCOMPLETE" || closed;
  const seq = s.kind === "CREW_ONLY" ? CREW_ONLY_STATUSES : REGULAR_SEQUENCE;
  const next = nextRegularStatus(s.status, s.kind);
  const pendingCount = outbox.filter((o) => o.state === "pending" || o.state === "sending").length;
  const rejected = outbox.filter((o) => o.state === "rejected");
  const openEmergencies = s.emergencies.filter((e) => !e.resolved);
  const unconfirmedEmergency = outbox.find((o) => o.event.type === "EMERGENCY" && o.state !== "confirmed");

  return (
    <div className="mx-auto max-w-xl pb-28">
      {/* Kopf */}
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-2 backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-lg font-bold">{s.caseId}</div>
            <div className="truncate text-xs text-slate-600 dark:text-slate-400">{dto.reference} · {dto.organizationName} · {s.callSign ?? "Fahrzeug?"}</div>
          </div>
          <SyncBadge online={online} pending={pendingCount} rejected={rejected.length} />
        </div>
        {cacheAt && <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Offline – angezeigter Stand vom {fmtRelativeDay(cacheAt, now, TZ)}. Neue Meldungen werden gespeichert und automatisch gesendet.</p>}
      </header>

      <main className="space-y-4 px-4 pt-4">
        {unconfirmedEmergency && <EmergencyNotConfirmed item={unconfirmedEmergency} now={now} mocPhone={mocPhone} />}

        {dto.locationRequest && (dto.locationRequest.status !== "FULFILLED") && !ended && (
          <LocationRequestCard id={id} req={dto.locationRequest} minutes={dto.settings.onceVisibleMinutes} onDone={load} />
        )}
        {dto.onceVisibleUntil && dto.locationRequest?.status === "FULFILLED" && (
          <div className="rounded-xl border-2 border-sky-500 bg-sky-50 p-3 text-sm dark:bg-sky-950">
            <b>Einmaliger Standort ist für das MOC sichtbar</b> bis {fmtTime(dto.onceVisibleUntil, TZ)} Uhr.
            <div className="mt-2">
              <Btn onClick={async () => { await crewFetch(id, `/location-requests/${dto.locationRequest!.id}`, { method: "POST", body: JSON.stringify({ action: "end" }) }).catch(() => {}); void load(); }}>
                Anzeige jetzt beenden
              </Btn>
            </div>
          </div>
        )}

        {/* Aktueller Status */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-800" aria-live="polite">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Aktueller Status</div>
          <div className="mt-1"><StatusBadge status={s.status} size="xl" /></div>
          {s.statusAt && <div className="mt-2 text-sm text-slate-600 dark:text-slate-300">seit {fmtRelativeDay(s.statusAt, now, TZ)} ({fmtDuration(now - Date.parse(s.statusAt))})</div>}
          {s.phase && <div className="mt-1 text-sm">Phase: <b>{PHASE_LABELS[s.phase.phase]}</b></div>}
          {s.nextDestination && <div className="text-sm">Nächstes Ziel: <b>{s.nextDestination.label}</b></div>}
          {s.eta && s.eta.state === "ACTIVE" && <div className="text-sm">ETA: <b>{fmtRelativeDay(s.eta.etaAt, now, TZ)}</b> – {s.eta.target.label}</div>}
          {openEmergencies.map((e) => (
            <div key={e.emergencyId} className="mt-2 rounded-lg border-2 border-red-700 bg-red-50 p-2 text-sm dark:bg-red-950">
              <b>Notfall / Zieländerung gemeldet:</b> {e.description} → {e.newDestination ?? "Zielkrankenhaus noch offen"}
              <div className="mt-1"><Btn variant="emergency" onClick={() => setSheet({ kind: "emergencyUpdate", emergencyId: e.emergencyId })}>Notfall ergänzen</Btn></div>
            </div>
          ))}
          {s.lifecycle === "ENDED_INCOMPLETE" && (
            <div className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-2 text-sm dark:bg-amber-950">
              <b>Fahrt beendet – Abschluss unvollständig.</b> Es fehlt: {s.missing.join(", ")}.
              <div className="mt-2 flex flex-wrap gap-2">
                {s.missing.includes("Gesamtkilometer") && <Btn variant="primary" onClick={() => setSheet({ kind: "km" })}>Gesamtkilometer eintragen</Btn>}
                {s.missing.includes("Abschlussmeldung") && <Btn variant="primary" onClick={() => setSheet({ kind: "closing" })}>Abschlussmeldung</Btn>}
              </div>
            </div>
          )}
          {closed && <div className="mt-3 rounded-lg bg-emerald-50 p-2 text-sm font-semibold text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">✓ Transport {s.lifecycle === "CANCELLED" ? "storniert" : "vollständig abgeschlossen"}. Korrekturen und Nachträge sind noch begrenzt möglich.</div>}
        </section>

        {/* Unterbrechung */}
        {s.interruption && (
          <section className="rounded-2xl border-2 border-indigo-400 bg-indigo-50 p-4 dark:bg-indigo-950">
            <div className="font-bold">⏸ Fahrt unterbrochen: {INTERRUPTION_REASON_LABELS[s.interruption.reason]}</div>
            <div className="text-sm">seit {fmtRelativeDay(s.interruption.startedAt, now, TZ)}{s.interruption.expectedResumeAt && <> · geplante Weiterfahrt {fmtRelativeDay(s.interruption.expectedResumeAt, now, TZ)}</>}</div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Während der Unterbrechung werden keine Standortdaten erhoben. Ruhezeiten haben Vorrang – die Weiterfahrt bestimmen Sie.</p>
            <Btn variant="primary" className="mt-3 w-full text-lg" onClick={() => setSheet({ kind: "resume" })}>▶ Fahrt fortsetzen</Btn>
          </section>
        )}

        {/* Statusknöpfe */}
        {!ended && (
          <section>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Status melden</h2>
            {next && (
              <button type="button" onClick={() => setSheet({ kind: "status", status: next })} className="mb-3 flex w-full items-center gap-4 rounded-2xl border-4 border-red-700 bg-white p-4 text-left shadow-sm active:scale-[.99] dark:bg-slate-800">
                <span className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-red-700 text-4xl font-black text-white">{next}</span>
                <span>
                  <span className="block text-xs font-semibold uppercase text-red-700 dark:text-red-300">Nächster regulärer Status</span>
                  <span className="block text-xl font-bold">{STATUS_LABELS[next]}</span>
                  <span className="block text-sm text-slate-600 dark:text-slate-300">{STATUS_DESCRIPTIONS[next]}</span>
                </span>
              </button>
            )}
            <div className="grid grid-cols-3 gap-2">
              {(showAll ? REGULAR_SEQUENCE : seq).filter((x) => x !== next).map((st) => (
                <button key={st} type="button" onClick={() => setSheet({ kind: "status", status: st })} className={`flex min-h-16 flex-col items-center justify-center rounded-xl border-2 p-2 ${st === s.status ? "border-slate-900 dark:border-white" : "border-slate-300 dark:border-slate-600"} bg-white dark:bg-slate-800`}>
                  <span className="text-2xl font-black">{st}</span>
                  <span className="text-center text-xs leading-tight">{STATUS_LABELS[st]}{st === s.status ? " (aktuell)" : ""}</span>
                </button>
              ))}
            </div>
            {s.kind === "CREW_ONLY" && !showAll && <button type="button" className="mt-2 text-sm underline" onClick={() => setShowAll(true)}>Weitere Status anzeigen</button>}
          </section>
        )}

        {/* Schnellaktionen */}
        <section className="grid grid-cols-2 gap-2">
          <Btn className="min-h-14" onClick={() => setSheet({ kind: "message" })}>✉ Mitteilung</Btn>
          {!ended && <Btn className="min-h-14" onClick={() => setSheet({ kind: "eta" })}>🕑 ETA {s.eta?.state === "ACTIVE" ? "ändern" : "angeben"}</Btn>}
          {!ended && !s.interruption && <Btn className="min-h-14" onClick={() => setSheet({ kind: "interrupt" })}>⏸ Fahrt unterbrechen</Btn>}
          <Btn className="min-h-14" onClick={() => setSheet({ kind: "more" })}>… Weitere Aktionen</Btn>
        </section>

        {/* Standortfreigabe */}
        {!ended && dto.settings.liveEnabled && <LiveLocation id={id} dto={dto} now={now} onChange={load} onInfo={() => setSheet({ kind: "liveInfo" })} resting={!!s.interruption && ["HOTEL_OVERNIGHT", "REST"].includes(s.interruption.reason)} />}

        {/* Übermittlungsstatus */}
        {outbox.length > 0 && (
          <section className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
            <h2 className="mb-1 font-semibold">Übermittlung</h2>
            <ul className="space-y-1">
              {outbox.slice().reverse().map((o) => (
                <li key={o.event.id} className="flex items-start justify-between gap-2">
                  <span>
                    <OutboxBadge state={o.state} /> {describeEntry({ type: o.event.type, payload: o.event.payload })}
                    <span className="block text-xs text-slate-500">Ereignis {fmtTime(o.event.occurredAt, TZ)}{o.error ? ` · ${o.error}` : ""}</span>
                  </span>
                  {o.state === "rejected" && <button type="button" className="text-xs underline" onClick={() => { discard(id, o.event.id); refreshOutbox(); }}>Verwerfen</button>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Verlauf */}
        <details className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <summary className="cursor-pointer font-semibold">Verlauf ({s.timeline.length})</summary>
          <ol className="mt-2 space-y-2 text-sm">
            {s.timeline.slice().reverse().map((t) => (
              <li key={t.eventId} className={`border-l-4 pl-2 ${t.type === "EMERGENCY" ? "border-red-700" : "border-slate-300 dark:border-slate-600"} ${t.voided ? "line-through opacity-60" : ""}`}>
                <div className="text-xs text-slate-500">{fmtRelativeDay(t.occurredAt, now, TZ)}{t.late ? ` · gemeldet ${fmtTime(t.receivedAt, TZ)}` : ""}{t.corrected ? " · korrigiert" : ""} · {t.actorLabel}</div>
                <div>{describeEntry(t)}</div>
              </li>
            ))}
          </ol>
        </details>

        <div className="pt-2 text-center">
          <Link href="/t" className="text-sm underline">Alle Transporte auf diesem Gerät</Link>
        </div>
      </main>

      {/* Notfall – klein, aber jederzeit erreichbar */}
      {!closed && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-2 dark:border-slate-700 dark:bg-slate-900/95">
          <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
            {mocPhone ? <a href={`tel:${mocPhone}`} className="text-sm font-semibold underline">📞 MOC anrufen</a> : <span className="text-xs text-slate-500">MOC-Telefon laut Auftrag</span>}
            <Btn variant="emergency" className="min-h-10 px-3 text-sm" onClick={() => setSheet({ kind: "emergency" })}>⚠ Notfall melden</Btn>
          </div>
        </div>
      )}

      {toast && <div role="status" className="fixed inset-x-4 bottom-20 z-30 mx-auto max-w-md rounded-xl bg-emerald-700 p-3 text-center font-semibold text-white shadow-lg">{toast}</div>}

      {sheet?.kind === "status" && <StatusSheet status={sheet.status} dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "message" && <MessageSheet onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "eta" && <EtaSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "interrupt" && <InterruptSheet onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "resume" && s.interruption && <ResumeSheet interruptionId={s.interruption.interruptionId} dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "emergency" && <EmergencySheet onClose={() => setSheet(null)} submit={submit} mocPhone={mocPhone} />}
      {sheet?.kind === "emergencyUpdate" && <EmergencyUpdateSheet emergencyId={sheet.emergencyId} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "km" && <KmSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "closing" && <ClosingSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "phase" && <PhaseSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "waypoint" && <WaypointSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "correct" && <CorrectSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "details" && <DetailsSheet dto={dto} onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "abort" && <AbortSheet onClose={() => setSheet(null)} submit={submit} />}
      {sheet?.kind === "liveInfo" && <LiveInfoSheet dto={dto} onClose={() => setSheet(null)} />}
      {sheet?.kind === "more" && (
        <Modal title="Weitere Aktionen" onClose={() => setSheet(null)}>
          <div className="grid gap-2">
            {!ended && <Btn onClick={() => setSheet({ kind: "phase" })}>Phase / nächstes Ziel angeben</Btn>}
            {!ended && <Btn onClick={() => setSheet({ kind: "waypoint" })}>Wegpunkt / Zwischenstopp</Btn>}
            <Btn onClick={() => setSheet({ kind: "correct" })}>Eingabe korrigieren</Btn>
            <Btn onClick={() => setSheet({ kind: "details" })}>Fall-ID, Fahrzeug, Telefon ändern</Btn>
            {(s.status === 8 || s.status === 1 || ended) && <Btn onClick={() => setSheet({ kind: "closing" })}>Abschlussmeldung {s.closingReport ? "ändern" : "erfassen"}</Btn>}
            {(s.status === 2 || ended) && <Btn onClick={() => setSheet({ kind: "km" })}>Gesamtkilometer</Btn>}
            {!ended && <Btn variant="danger" onClick={() => setSheet({ kind: "abort" })}>Transport abbrechen</Btn>}
            <Btn variant="ghost" onClick={async () => {
              if (!confirm("Transport von diesem Gerät entfernen? Ihr Zugang wird widerrufen.")) return;
              await crewFetch(id, "/leave", { method: "POST" }).catch(() => {});
              removeAccess(id);
              router.push("/t");
            }}>Gerät von diesem Transport abmelden</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Bausteine

function SyncBadge({ online, pending, rejected }: { online: boolean; pending: number; rejected: number }) {
  if (rejected) return <span className="rounded-full border-2 border-red-700 px-3 py-1 text-xs font-bold text-red-700 dark:text-red-300">⚠ {rejected} abgelehnt</span>;
  if (!online) return <span className="rounded-full border-2 border-amber-600 px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-200">Offline{pending ? ` · ${pending} ausstehend` : ""}</span>;
  if (pending) return <span className="rounded-full border-2 border-amber-600 px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-200">↻ {pending} wird gesendet</span>;
  return <span className="rounded-full border-2 border-emerald-700 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-200">✓ Alles übermittelt</span>;
}

function OutboxBadge({ state }: { state: OutboxItem["state"] }) {
  const m = {
    pending: ["⏳ noch nicht übermittelt", "text-amber-800 dark:text-amber-300"],
    sending: ["↻ wird übertragen", "text-amber-800 dark:text-amber-300"],
    confirmed: ["✓ vom Server bestätigt", "text-emerald-800 dark:text-emerald-300"],
    rejected: ["✗ abgelehnt", "text-red-700 dark:text-red-300"],
  }[state];
  return <span className={`font-semibold ${m[1]}`}>{m[0]}</span>;
}

function EmergencyNotConfirmed({ item, now, mocPhone }: { item: OutboxItem; now: number; mocPhone: string | null }) {
  const waiting = now - Date.parse(item.queuedAt);
  const failed = item.state === "rejected" || waiting > 8000;
  return (
    <div role="alert" className={`rounded-xl border-4 p-3 ${failed ? "border-red-700 bg-red-100 dark:bg-red-950" : "border-amber-500 bg-amber-50 dark:bg-amber-950"}`}>
      <b>{failed ? "⚠ Notfallmeldung ist NICHT beim MOC eingegangen!" : "Notfallmeldung wird übertragen …"}</b>
      <p className="text-sm">{failed ? "Bitte sofort telefonisch an das MOC melden." : "Erst nach Serverbestätigung gilt sie als eingegangen."} {item.error}</p>
      {failed && mocPhone && <a href={`tel:${mocPhone}`} className="mt-2 block rounded-lg bg-red-700 p-3 text-center text-lg font-bold text-white">📞 MOC jetzt anrufen</a>}
    </div>
  );
}

type SubmitFn = (items: { type: EventType; payload: unknown }[], occurredAt?: Date | null, okText?: string) => boolean;

function StatusSheet({ status, dto, onClose, submit }: { status: StatusCode; dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const s = dto.state;
  const [msg, setMsg] = useState("");
  const [time, setTime] = useState<Date | null>(null);
  const [withEta, setWithEta] = useState(false);
  const [eta, setEta] = useState(() => new Date(Date.now() + 30 * 60_000));
  const [target, setTarget] = useState(status === 7 ? s.destination ?? "" : status === 3 ? s.pickup ?? s.nextDestination?.label ?? "" : "");
  const [closing, setClosing] = useState<ClosingCategory | null>(null);
  const [closingText, setClosingText] = useState("");
  const [km, setKm] = useState("");
  const [kmLater, setKmLater] = useState(false);
  const [kmConfirm, setKmConfirm] = useState(false);
  const earlierRemarks = s.messages.length > 0 || s.emergencies.length > 0;
  const askEta = status === 3 || status === 7;
  const needsClosing = status === 8 && s.kind === "PATIENT" && !s.closingReport;
  const kmCheck = km ? checkKm(Number(km), { ...DEFAULT_THRESHOLDS, kmConfirmAbove: dto.settings.kmConfirmAbove }) : null;

  const send = () => {
    const items: { type: EventType; payload: unknown }[] = [{ type: "STATUS", payload: { status } }];
    if (msg.trim()) items.push({ type: "MESSAGE", payload: { text: msg.trim() } });
    if (askEta && withEta && target.trim()) items.push({ type: "ETA", payload: { etaAt: eta.toISOString(), target: { label: target.trim() } } });
    else if (askEta && target.trim() && target.trim() !== s.nextDestination?.label) items.push({ type: "NEXT_DESTINATION", payload: { target: { label: target.trim() } } });
    if (needsClosing) items.push({ type: "CLOSING_REPORT", payload: closing === "NONE" ? { category: "NONE", noFurther: earlierRemarks || undefined } : { category: closing, text: closingText.trim() } });
    if (status === 2 && !kmLater) items.push({ type: "TOTAL_KM", payload: { km: Number(km), confirmedImplausible: kmConfirm || undefined } });
    submit(items, time, `Status ${status} gemeldet`);
  };
  const disabled =
    (needsClosing && (!closing || (closing !== "NONE" && closingText.trim().length < 3))) ||
    (status === 2 && !kmLater && (!kmCheck?.ok || (kmCheck.needsConfirm && !kmConfirm))) ||
    (askEta && withEta && !target.trim());

  return (
    <Modal title={`Status ${status} – ${STATUS_LABELS[status]}`} onClose={onClose}>
      <div className="space-y-4">
        <EventTimeField value={time} onChange={setTime} />
        {askEta && (
          <div className="space-y-2">
            <Field label={status === 3 ? "Nächstes Ziel (z. B. Krankenhaus, Flughafen, Hotel)" : "Patientenziel"}>
              <input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} maxLength={200} />
            </Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={withEta} onChange={(e) => setWithEta(e.target.checked)} /> Erwartete Ankunftszeit angeben (optional)</label>
            {withEta && <ClockPicker label="ETA (z. B. laut Navigation)" value={eta} onChange={setEta} mode="future" />}
          </div>
        )}
        {needsClosing && (
          <ClosingFields category={closing} setCategory={setClosing} text={closingText} setText={setClosingText} earlierRemarks={earlierRemarks} />
        )}
        {status === 2 && (
          <div className="space-y-2">
            <Field label="Tatsächlich gefahrene Gesamtkilometer des gesamten Auftrags" hint="Anfahrt, Crew-Transfers, Hotel, Patiententransport, Rückfahrt – tatsächlicher Wert, keine Schätzung.">
              <input className={inputCls} inputMode="numeric" value={km} disabled={kmLater} onChange={(e) => { setKm(e.target.value.replace(/\D/g, "").slice(0, 5)); setKmConfirm(false); }} />
            </Field>
            {kmCheck && !kmCheck.ok && <p className="text-sm text-red-700">{kmCheck.text}</p>}
            {kmCheck?.needsConfirm && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={kmConfirm} onChange={(e) => setKmConfirm(e.target.checked)} />{kmCheck.text}</label>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={kmLater} onChange={(e) => setKmLater(e.target.checked)} /> Kilometer liegen noch nicht vor – später nachreichen</label>
          </div>
        )}
        <Field label="Mitteilung (optional)">
          <textarea className={inputCls + " min-h-20 py-2"} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} placeholder="z. B. Patient noch nicht transportbereit" />
        </Field>
        <p className="text-xs text-slate-500">Bitte keine Bedienung während der Fahrt – Meldung nur im Stand bzw. durch Beifahrer.</p>
        <Btn variant="primary" className="w-full min-h-14 text-lg" disabled={disabled} onClick={send}>Status {status} senden</Btn>
      </div>
    </Modal>
  );
}

function ClosingFields({ category, setCategory, text, setText, earlierRemarks }: { category: ClosingCategory | null; setCategory: (c: ClosingCategory) => void; text: string; setText: (t: string) => void; earlierRemarks: boolean }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">Abschlussmeldung zum Patiententransport (Pflicht)</legend>
      {CLOSING_CATEGORIES.map((c) => (
        <label key={c} className={`flex min-h-11 items-center gap-2 rounded-lg border p-2 ${category === c ? "border-red-700 bg-red-50 dark:bg-red-950" : "border-slate-300 dark:border-slate-600"}`}>
          <input type="radio" name="closing" className="h-5 w-5" checked={category === c} onChange={() => setCategory(c)} />
          {c === "NONE" && earlierRemarks ? "Ohne weitere Besonderheiten" : CLOSING_CATEGORY_LABELS[c]}
        </label>
      ))}
      {category && category !== "NONE" && (
        <Field label="Kurze Beschreibung (Pflicht)" hint="Nur organisatorisch Notwendiges – keine ausführliche medizinische Dokumentation.">
          <textarea className={inputCls + " min-h-20 py-2"} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
        </Field>
      )}
    </fieldset>
  );
}

function MessageSheet({ onClose, submit }: { onClose: () => void; submit: SubmitFn }) {
  const [msg, setMsg] = useState("");
  const [time, setTime] = useState<Date | null>(null);
  const quick = ["Medical Crew noch nicht eingetroffen", "Flugzeug verspätet", "Patient noch nicht transportbereit", "Verzögerung bei der Übergabe", "Geänderter Treffpunkt", "Bitte um Rückruf"];
  return (
    <Modal title="Mitteilung an das MOC" onClose={onClose}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">{quick.map((q) => <button key={q} type="button" onClick={() => setMsg(q)} className="rounded-full border border-slate-300 px-3 py-1 text-sm dark:border-slate-600">{q}</button>)}</div>
        <textarea className={inputCls + " min-h-28 py-2"} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} autoFocus />
        <EventTimeField value={time} onChange={setTime} />
        <Btn variant="primary" className="w-full min-h-12" disabled={!msg.trim()} onClick={() => submit([{ type: "MESSAGE", payload: { text: msg.trim() } }], time, "Mitteilung gespeichert")}>Senden</Btn>
      </div>
    </Modal>
  );
}

function EtaSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const s = dto.state;
  const [eta, setEta] = useState(() => (s.eta?.state === "ACTIVE" ? new Date(s.eta.etaAt) : new Date(Date.now() + 30 * 60_000)));
  const [target, setTarget] = useState(s.eta?.target.label ?? s.nextDestination?.label ?? "");
  const [dur, setDur] = useState("");
  return (
    <Modal title="Erwartete Ankunftszeit" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Ziel der ETA"><input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} maxLength={200} placeholder="z. B. Krankenhaus Musterstadt" /></Field>
        {s.waypoints.filter((w) => !w.removed && !w.actualArrival).length > 0 && (
          <div className="flex flex-wrap gap-2">{s.waypoints.filter((w) => !w.removed && !w.actualArrival).map((w) => <button key={w.waypointId} type="button" className="rounded-full border px-3 py-1 text-sm" onClick={() => setTarget(w.label)}>{w.label}</button>)}</div>
        )}
        <ClockPicker label="Ankunft (z. B. laut Navigation)" value={eta} onChange={setEta} mode="future" />
        <Field label="… oder verbleibende Fahrtdauer in Minuten">
          <input className={inputCls} inputMode="numeric" value={dur} onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 4); setDur(v); if (v) setEta(new Date(Date.now() + Number(v) * 60_000)); }} />
        </Field>
        <Btn variant="primary" className="w-full min-h-12" disabled={!target.trim()} onClick={() => submit([{ type: "ETA", payload: { etaAt: eta.toISOString(), target: { label: target.trim() } } }], null, "ETA gespeichert")}>ETA senden</Btn>
      </div>
    </Modal>
  );
}

function InterruptSheet({ onClose, submit }: { onClose: () => void; submit: SubmitFn }) {
  const [reason, setReason] = useState<InterruptionReason>("HOTEL_OVERNIGHT");
  const [place, setPlace] = useState("");
  const [time, setTime] = useState<Date | null>(null);
  const [withResume, setWithResume] = useState(false);
  const [resume, setResume] = useState(() => { const d = new Date(Date.now() + 10 * 3600_000); d.setMinutes(0); return d; });
  const [msg, setMsg] = useState("");
  return (
    <Modal title="Fahrt unterbrechen" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {INTERRUPTION_REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className={`min-h-12 rounded-lg border-2 p-2 text-sm ${reason === r ? "border-red-700 bg-red-50 font-bold dark:bg-red-950" : "border-slate-300 dark:border-slate-600"}`}>{INTERRUPTION_REASON_LABELS[r]}</button>)}
        </div>
        <Field label="Ort (optional)"><input className={inputCls} value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} placeholder="z. B. Hotel Musterstadt" /></Field>
        <EventTimeField value={time} onChange={setTime} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={withResume} onChange={(e) => setWithResume(e.target.checked)} /> Erwartete Weiterfahrt angeben (optional)</label>
        {withResume && <ClockPicker label="Geplante Weiterfahrt" value={resume} onChange={setResume} mode="future" />}
        <Field label="Mitteilung (optional)"><input className={inputCls} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} /></Field>
        <p className="text-xs text-slate-500">Der Rettungsdienststatus bleibt erhalten. Eine aktive Standortfreigabe endet bei Übernachtung/Ruhezeit automatisch.</p>
        <Btn variant="primary" className="w-full min-h-12" onClick={() => {
          const items: { type: EventType; payload: unknown }[] = [{ type: "INTERRUPTION_START", payload: { interruptionId: rid("int"), reason, place: place.trim() ? { label: place.trim() } : undefined, expectedResumeAt: withResume ? resume.toISOString() : undefined } }];
          if (msg.trim()) items.push({ type: "MESSAGE", payload: { text: msg.trim() } });
          submit(items, time, "Unterbrechung gespeichert");
        }}>Unterbrechung melden</Btn>
      </div>
    </Modal>
  );
}

function ResumeSheet({ interruptionId, dto, onClose, submit }: { interruptionId: string; dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const [time, setTime] = useState<Date | null>(null);
  const [target, setTarget] = useState(dto.state.nextDestination?.label ?? dto.state.pickup ?? "");
  const [withEta, setWithEta] = useState(false);
  const [eta, setEta] = useState(() => new Date(Date.now() + 45 * 60_000));
  return (
    <Modal title="Fahrt fortsetzen" onClose={onClose}>
      <div className="space-y-3">
        <EventTimeField value={time} onChange={setTime} />
        <Field label="Nächster Zielort"><input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} maxLength={200} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={withEta} onChange={(e) => setWithEta(e.target.checked)} /> Neue ETA angeben</label>
        {withEta && <ClockPicker label="ETA" value={eta} onChange={setEta} mode="future" />}
        <Btn variant="primary" className="w-full min-h-12" onClick={() => {
          const items: { type: EventType; payload: unknown }[] = [{ type: "INTERRUPTION_END", payload: { interruptionId } }];
          if (target.trim()) items.push(withEta ? { type: "ETA", payload: { etaAt: eta.toISOString(), target: { label: target.trim() } } } : { type: "NEXT_DESTINATION", payload: { target: { label: target.trim() } } });
          submit(items, time, "Fahrtfortsetzung gespeichert");
        }}>Fortsetzung melden</Btn>
        <p className="text-xs text-slate-500">Eine Live-Standortfreigabe muss bei Bedarf erneut ausdrücklich aktiviert werden.</p>
      </div>
    </Modal>
  );
}

function EmergencySheet({ onClose, submit, mocPhone }: { onClose: () => void; submit: SubmitFn; mocPhone: string | null }) {
  const [desc, setDesc] = useState("");
  const [hospital, setHospital] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [time, setTime] = useState<Date | null>(null);
  const [withEta, setWithEta] = useState(false);
  const [eta, setEta] = useState(() => new Date(Date.now() + 15 * 60_000));
  return (
    <Modal title="⚠ Notfall / außerplanmäßige Zieländerung" onClose={onClose} tone="emergency">
      <div className="space-y-3">
        <p className="rounded-lg bg-red-50 p-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100">Ersetzt <b>nicht</b> den Anruf beim MOC und die etablierten Notfallverfahren. Medizinische Maßnahmen haben Vorrang.{mocPhone && <> <a className="font-bold underline" href={`tel:${mocPhone}`}>MOC anrufen</a></>}</p>
        <Field label="Kurze Beschreibung / Grund (Pflicht)"><input className={inputCls} value={desc} onChange={(e) => setDesc(e.target.value)} maxLength={500} autoFocus placeholder="z. B. Zustandsverschlechterung" /></Field>
        <Field label="Abweichendes Zielkrankenhaus"><input className={inputCls} value={hospital} disabled={unknown} onChange={(e) => setHospital(e.target.value)} maxLength={200} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={unknown} onChange={(e) => setUnknown(e.target.checked)} /> Zielkrankenhaus steht noch nicht fest (später ergänzen)</label>
        <EventTimeField value={time} onChange={setTime} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={withEta} onChange={(e) => setWithEta(e.target.checked)} /> ETA am neuen Ziel angeben (optional)</label>
        {withEta && <ClockPicker label="ETA" value={eta} onChange={setEta} mode="future" />}
        <Btn variant="primary" className="w-full min-h-14 text-lg" disabled={desc.trim().length < 2 || (!unknown && !hospital.trim())} onClick={() => {
          const newDestination = unknown ? null : hospital.trim();
          const items: { type: EventType; payload: unknown }[] = [{ type: "EMERGENCY", payload: { emergencyId: rid("em"), description: desc.trim(), newDestination } }];
          if (withEta && newDestination) items.push({ type: "ETA", payload: { etaAt: eta.toISOString(), target: { label: newDestination } } });
          submit(items, time, "Notfallmeldung gespeichert");
        }}>Notfall an MOC senden</Btn>
      </div>
    </Modal>
  );
}

function EmergencyUpdateSheet({ emergencyId, onClose, submit }: { emergencyId: string; onClose: () => void; submit: SubmitFn }) {
  const [hospital, setHospital] = useState("");
  const [note, setNote] = useState("");
  return (
    <Modal title="Notfallmeldung ergänzen" onClose={onClose} tone="emergency">
      <div className="space-y-3">
        <Field label="Zielkrankenhaus (neu/geändert)"><input className={inputCls} value={hospital} onChange={(e) => setHospital(e.target.value)} maxLength={200} /></Field>
        <Field label="Ergänzung"><input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
        <Btn variant="primary" className="w-full min-h-12" disabled={!hospital.trim() && !note.trim()} onClick={() => submit([{ type: "EMERGENCY_UPDATE", payload: { emergencyId, newDestination: hospital.trim() || undefined, note: note.trim() || undefined } }], null, "Ergänzung gespeichert")}>Senden</Btn>
      </div>
    </Modal>
  );
}

function KmSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const [km, setKm] = useState(dto.state.totalKm ? String(dto.state.totalKm.km) : "");
  const [confirmed, setConfirmed] = useState(false);
  const [msg, setMsg] = useState("");
  const c = km ? checkKm(Number(km), { ...DEFAULT_THRESHOLDS, kmConfirmAbove: dto.settings.kmConfirmAbove }) : null;
  return (
    <Modal title="Gesamtkilometer" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Tatsächlich gefahrene Gesamtkilometer des gesamten Auftrags"><input className={inputCls} inputMode="numeric" value={km} onChange={(e) => { setKm(e.target.value.replace(/\D/g, "").slice(0, 5)); setConfirmed(false); }} autoFocus /></Field>
        {c && !c.ok && <p className="text-sm text-red-700">{c.text}</p>}
        {c?.needsConfirm && <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-6 w-6" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />{c.text}</label>}
        <Field label="Abschließende Mitteilung (optional)"><input className={inputCls} value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} /></Field>
        <Btn variant="primary" className="w-full min-h-12" disabled={!c?.ok || (c.needsConfirm && !confirmed)} onClick={() => {
          const items: { type: EventType; payload: unknown }[] = [{ type: "TOTAL_KM", payload: { km: Number(km), confirmedImplausible: confirmed || undefined } }];
          if (msg.trim()) items.push({ type: "MESSAGE", payload: { text: msg.trim() } });
          submit(items, null, "Kilometer gespeichert");
        }}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function ClosingSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const [cat, setCat] = useState<ClosingCategory | null>(dto.state.closingReport?.category ?? null);
  const [text, setText] = useState(dto.state.closingReport?.text ?? "");
  const earlier = dto.state.messages.length > 0 || dto.state.emergencies.length > 0;
  return (
    <Modal title="Abschlussmeldung" onClose={onClose}>
      <div className="space-y-3">
        <ClosingFields category={cat} setCategory={setCat} text={text} setText={setText} earlierRemarks={earlier} />
        <Btn variant="primary" className="w-full min-h-12" disabled={!cat || (cat !== "NONE" && text.trim().length < 3)} onClick={() => submit([{ type: "CLOSING_REPORT", payload: cat === "NONE" ? { category: "NONE", noFurther: earlier || undefined } : { category: cat, text: text.trim() } }], null, "Abschlussmeldung gespeichert")}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function PhaseSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const st = dto.state.status;
  const suggested = st ? PHASE_SUGGESTIONS[st] : [];
  const [phase, setPhase] = useState<Phase | null>(null);
  const [target, setTarget] = useState("");
  const list = [...suggested, ...PHASES.filter((p) => !suggested.includes(p))];
  return (
    <Modal title="Aktuelle Phase / nächstes Ziel" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-slate-500">Die Phase ergänzt den Status – sie verändert ihn nicht.</p>
        <div className="grid grid-cols-2 gap-2">
          {list.map((p) => <button key={p} type="button" onClick={() => setPhase(p)} className={`min-h-11 rounded-lg border-2 p-2 text-left text-sm ${phase === p ? "border-red-700 bg-red-50 font-bold dark:bg-red-950" : suggested.includes(p) ? "border-slate-400" : "border-slate-200 dark:border-slate-700"}`}>{PHASE_LABELS[p]}</button>)}
        </div>
        <Field label="Nächstes Ziel (optional)"><input className={inputCls} value={target} onChange={(e) => setTarget(e.target.value)} maxLength={200} /></Field>
        <Btn variant="primary" className="w-full min-h-12" disabled={!phase && !target.trim()} onClick={() => {
          const items: { type: EventType; payload: unknown }[] = [];
          if (phase) items.push({ type: "PHASE", payload: { phase } });
          if (target.trim()) items.push({ type: "NEXT_DESTINATION", payload: { target: { label: target.trim() } } });
          submit(items, null, "Gespeichert");
        }}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function WaypointSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const [kind, setKind] = useState<WaypointKind>("AIRPORT");
  const [purpose, setPurpose] = useState<WaypointPurpose | "">("STOPOVER");
  const [label, setLabel] = useState("");
  const wps = dto.state.waypoints.filter((w) => !w.removed);
  return (
    <Modal title="Wegpunkte" onClose={onClose}>
      <div className="space-y-3">
        {wps.length > 0 && (
          <ul className="space-y-2">
            {wps.map((w) => (
              <li key={w.waypointId} className="rounded-lg border border-slate-200 p-2 text-sm dark:border-slate-700">
                <b>{w.label}</b> <span className="text-slate-500">({WAYPOINT_KIND_LABELS[w.kind]}{w.purpose ? ` · ${WAYPOINT_PURPOSE_LABELS[w.purpose]}` : ""})</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {!w.actualArrival && <Btn className="min-h-9 text-sm" onClick={() => submit([{ type: "WAYPOINT_UPDATE", payload: { waypointId: w.waypointId, actualArrival: new Date().toISOString() } }], null, "Ankunft gespeichert")}>Angekommen</Btn>}
                  {w.actualArrival && !w.actualDeparture && <Btn className="min-h-9 text-sm" onClick={() => submit([{ type: "WAYPOINT_UPDATE", payload: { waypointId: w.waypointId, actualDeparture: new Date().toISOString() } }], null, "Abfahrt gespeichert")}>Abgefahren</Btn>}
                  <Btn variant="ghost" className="min-h-9 text-sm" onClick={() => submit([{ type: "WAYPOINT_UPDATE", payload: { waypointId: w.waypointId, removed: true } }], null, "Entfernt")}>Entfernen</Btn>
                </div>
              </li>
            ))}
          </ul>
        )}
        <h3 className="font-semibold">Wegpunkt hinzufügen</h3>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Ort"><select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as WaypointKind)}>{WAYPOINT_KINDS.map((k) => <option key={k} value={k}>{WAYPOINT_KIND_LABELS[k]}</option>)}</select></Field>
          <Field label="Zweck"><select className={inputCls} value={purpose} onChange={(e) => setPurpose(e.target.value as WaypointPurpose)}>{WAYPOINT_PURPOSES.map((k) => <option key={k} value={k}>{WAYPOINT_PURPOSE_LABELS[k]}</option>)}</select></Field>
        </div>
        <Field label="Bezeichnung"><input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} maxLength={200} placeholder="z. B. Flughafen FRA Terminal 1" /></Field>
        <Btn variant="primary" className="w-full min-h-12" disabled={!label.trim()} onClick={() => submit([{ type: "WAYPOINT_ADD", payload: { waypointId: rid("wp"), kind, purpose: purpose || undefined, label: label.trim(), order: (wps.at(-1)?.order ?? 0) + 10 } }], null, "Wegpunkt gespeichert")}>Hinzufügen</Btn>
      </div>
    </Modal>
  );
}

function CorrectSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const own = dto.state.timeline.filter((t) => t.actorKind === "CREW" && !t.voided && CORRECTABLE_FIELDS[t.type]).slice().reverse().slice(0, 25);
  const [sel, setSel] = useState<string | null>(null);
  const [time, setTime] = useState<Date | null>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<StatusCode | null>(null);
  const [reason, setReason] = useState("");
  const entry = own.find((o) => o.eventId === sel);
  const choose = (o: (typeof own)[number]) => {
    const p = o.payload as Record<string, unknown>;
    setTime(new Date(o.occurredAt));
    setText(String(p.text ?? p.description ?? p.km ?? ""));
    setStatus((p.status as StatusCode) ?? null);
    setSel(o.eventId);
  };
  if (!entry) {
    return (
      <Modal title="Eingabe korrigieren" onClose={onClose}>
        <p className="mb-2 text-sm text-slate-600 dark:text-slate-300">Eigenen Eintrag wählen. Ursprünglicher und korrigierter Wert bleiben nachvollziehbar.</p>
        <ul className="space-y-1">{own.map((o) => <li key={o.eventId}><button type="button" className="w-full rounded-lg border border-slate-200 p-2 text-left text-sm dark:border-slate-700" onClick={() => choose(o)}><span className="text-xs text-slate-500">{fmtDateTime(o.occurredAt, TZ)}</span><br />{describeEntry(o)}</button></li>)}</ul>
        {own.length === 0 && <p className="text-sm">Keine korrigierbaren Einträge.</p>}
      </Modal>
    );
  }
  const p = entry.payload as Record<string, unknown>;
  const textField = entry.type === "MESSAGE" || entry.type === "INTERNAL_NOTE" ? "text" : entry.type === "EMERGENCY" ? "description" : entry.type === "TOTAL_KM" ? "km" : null;
  return (
    <Modal title="Eintrag korrigieren" onClose={onClose}>
      <div className="space-y-3">
        <p className="rounded bg-slate-50 p-2 text-sm dark:bg-slate-800">{describeEntry(entry)}</p>
        <ClockPicker label="Ereigniszeit" value={time ?? new Date(entry.occurredAt)} onChange={setTime} mode="past" />
        {entry.type === "STATUS" && (
          <div className="grid grid-cols-6 gap-1">{REGULAR_SEQUENCE.map((x) => <button key={x} type="button" onClick={() => setStatus(x)} className={`h-12 rounded-lg border-2 text-xl font-bold ${status === x ? "border-red-700 bg-red-50 dark:bg-red-950" : "border-slate-300"}`}>{x}</button>)}</div>
        )}
        {textField && <Field label="Wert"><input className={inputCls} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
        <Field label="Begründung (optional)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></Field>
        <div className="flex flex-wrap gap-2">
          <Btn variant="primary" onClick={() => {
            const changes: Record<string, unknown> = {};
            if (entry.type === "STATUS" && status && status !== p.status) changes.status = status;
            if (textField && text !== String(p[textField] ?? "")) changes[textField] = textField === "km" ? Number(text) : text;
            const newOccurredAt = time && Math.abs(time.getTime() - Date.parse(entry.occurredAt)) >= 60_000 ? time.toISOString() : undefined;
            submit([{ type: "CORRECTION", payload: { targetEventId: entry.eventId, changes, newOccurredAt, reason: reason.trim() || undefined } }], null, "Korrektur gespeichert");
          }}>Korrektur speichern</Btn>
          {entry.type !== "EMERGENCY" && <Btn variant="danger" onClick={() => submit([{ type: "CORRECTION", payload: { targetEventId: entry.eventId, changes: {}, void: true, reason: reason.trim() || undefined } }], null, "Eintrag zurückgezogen")}>Eintrag zurückziehen</Btn>}
        </div>
      </div>
    </Modal>
  );
}

function DetailsSheet({ dto, onClose, submit }: { dto: CrewTransportDto; onClose: () => void; submit: SubmitFn }) {
  const s = dto.state;
  const [caseId, setCaseId] = useState(s.caseId ?? "");
  const [callSign, setCallSign] = useState(s.callSign ?? "");
  const [phone, setPhone] = useState(s.phone ?? "");
  const [reason, setReason] = useState("");
  return (
    <Modal title="Angaben ändern" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Fall-ID" hint="Eine geänderte Fall-ID muss das MOC erneut bestätigen."><input className={inputCls} value={caseId} onChange={(e) => setCaseId(e.target.value)} /></Field>
        <Field label="Fahrzeugkennung / Funkrufname"><input className={inputCls} value={callSign} onChange={(e) => setCallSign(e.target.value)} /></Field>
        <Field label="Telefonische Erreichbarkeit"><input className={inputCls} inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Begründung (optional)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Btn variant="primary" className="w-full min-h-12" onClick={() => {
          const p: Record<string, unknown> = {};
          if (caseId.trim().toUpperCase().replace(/\s+/g, "") !== s.caseId) p.caseId = caseId;
          if (callSign.trim() !== (s.callSign ?? "")) p.callSign = callSign.trim();
          if (phone.replace(/[^\d+]/g, "") !== (s.phone ?? "")) p.phone = phone;
          if (!Object.keys(p).length) return onClose();
          if (reason.trim()) p.reason = reason.trim();
          submit([{ type: "DETAILS_UPDATE", payload: p }], null, "Änderung gespeichert");
        }}>Speichern</Btn>
      </div>
    </Modal>
  );
}

function AbortSheet({ onClose, submit }: { onClose: () => void; submit: SubmitFn }) {
  const [reason, setReason] = useState("");
  return (
    <Modal title="Transport abbrechen" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Grund (Pflicht)"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
        <p className="text-xs text-slate-500">Danach bitte die tatsächlich gefahrenen Gesamtkilometer eintragen.</p>
        <Btn variant="danger" className="w-full min-h-12" disabled={reason.trim().length < 3} onClick={() => submit([{ type: "ABORT", payload: { reason: reason.trim() } }], null, "Abbruch gespeichert")}>Abbruch melden</Btn>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Standort

function LiveInfoSheet({ dto, onClose }: { dto: CrewTransportDto; onClose: () => void }) {
  return (
    <Modal title="Hinweise zur Standortfreigabe" onClose={onClose}>
      <LiveInfoText hours={dto.settings.liveMaxHours} />
    </Modal>
  );
}

function LiveInfoText({ hours }: { hours: number }) {
  return (
    <div className="space-y-2 text-sm">
      <p><b>Zweck:</b> ausschließlich operative Transportkoordination durch das MOC (z. B. Treffpunkt, Ankunft). Keine Arbeitszeit-, Leistungs- oder Verhaltenskontrolle.</p>
      <p><b>Freiwillig:</b> Die Freigabe ist keine Voraussetzung für die Nutzung. Eine Ablehnung hat keine Nachteile. Sie gilt nur für diesen Transport und kann jederzeit beendet werden.</p>
      <p><b>Empfänger:</b> berechtigte Mitarbeitende des Medical Operations Center.</p>
      <p><b>Umfang & Speicherung:</b> nur der jeweils aktuelle Standort dieses Geräts samt Genauigkeit – kein Verlauf, keine Fahrtroute. Die Position wird nach spätestens 10 Minuten ohne Aktualisierung und mit Ende der Freigabe gelöscht; sie wird nicht in die Transporthistorie oder Exporte übernommen.</p>
      <p><b>Dauer:</b> bis Sie beenden, höchstens {hours} Stunden; automatisch beendet bei Übernachtung/Ruhezeit, Status 2, Abbruch oder Stornierung.</p>
      <p><b>Technische Grenzen:</b> Die Übermittlung funktioniert in der Regel nur, solange diese Seite geöffnet und der Bildschirm aktiv ist. Bei gesperrtem Gerät, im Hintergrund, ohne Netz oder im Energiesparmodus kann sie aussetzen – die App zeigt dann „letzte Übertragung vor …“. Der Gerätestandort ist nicht zwingend der Fahrzeugstandort.</p>
    </div>
  );
}

function LiveLocation({ id, dto, now, onChange, onInfo, resting }: { id: string; dto: CrewTransportDto; now: number; onChange: () => void; onInfo: () => void; resting: boolean }) {
  const [consentOpen, setConsentOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lastOk, setLastOk] = useState<number | null>(null);
  const [lastAcc, setLastAcc] = useState<number | null>(null);
  const watchRef = useRef<number | null>(null);
  const lastSentRef = useRef(0);
  const live = dto.live;
  const mine = !!live?.mine;

  useEffect(() => {
    if (!mine || !("geolocation" in navigator)) return;
    watchRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        setLastAcc(pos.coords.accuracy);
        if (Date.now() - lastSentRef.current < 20_000) return;
        if (!navigator.onLine) { setErr("Keine Verbindung – Positionen werden nicht gespeichert oder nachgesendet"); return; }
        lastSentRef.current = Date.now();
        try {
          await crewFetch(id, "/live", { method: "POST", body: JSON.stringify({ action: "fix", lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy, capturedAt: new Date(pos.timestamp).toISOString() }) });
          setLastOk(Date.now());
          setErr(null);
        } catch (e) {
          setErr((e as Error).message);
          if ((e as { status?: number }).status === 409) onChange();
        }
      },
      (e) => setErr(e.code === 1 ? "Standortberechtigung im Browser verweigert" : "Standort derzeit nicht bestimmbar"),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
    );
    return () => { if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current); };
  }, [mine, id, onChange]);

  const start = async () => {
    setErr(null);
    try {
      await crewFetch(id, "/live", { method: "POST", body: JSON.stringify({ action: "start", consentAcknowledged: true }) });
      setConsentOpen(false);
      onChange();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const stop = async () => {
    await crewFetch(id, "/live", { method: "POST", body: JSON.stringify({ action: "stop" }) }).catch(() => {});
    onChange();
  };

  if (resting) return <section className="rounded-xl border border-slate-200 p-3 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">📍 Standortfreigabe während Übernachtung/Ruhezeit nicht verfügbar.</section>;

  if (!live) {
    return (
      <section className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm"><b>📍 Live-Standort:</b> aus <span className="text-slate-500">(freiwillig)</span></div>
          <Btn className="min-h-10 text-sm" onClick={() => setConsentOpen(true)}>Freigeben …</Btn>
        </div>
        {err && <p className="mt-1 text-sm text-red-700">{err}</p>}
        {consentOpen && (
          <Modal title="Standort freiwillig freigeben?" onClose={() => setConsentOpen(false)}>
            <LiveInfoText hours={dto.settings.liveMaxHours} />
            <div className="mt-4 grid gap-2">
              <Btn variant="primary" className="min-h-12" onClick={start}>Für diesen Transport freigeben</Btn>
              <Btn onClick={() => setConsentOpen(false)}>Nicht freigeben</Btn>
            </div>
          </Modal>
        )}
      </section>
    );
  }
  const age = lastOk ? now - lastOk : live.lastReceivedAt ? now - Date.parse(live.lastReceivedAt) : null;
  const working = mine && age !== null && age < 90_000 && !err;
  return (
    <section className={`rounded-xl border-2 p-3 ${working ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950" : "border-amber-500 bg-amber-50 dark:bg-amber-950"}`} aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm">
          <b>📍 Standort wird an das MOC übermittelt</b>
          <div>{age === null ? "Noch keine Position übertragen" : `Letzte erfolgreiche Übertragung vor ${fmtDuration(age)}`}{lastAcc ? ` · ±${Math.round(lastAcc)} m` : ""}</div>
          <div className="text-xs">{working ? "Übermittlung funktioniert" : mine ? "Übermittlung derzeit gestört – Seite geöffnet lassen" : "Freigabe läuft auf einem anderen Gerät der Besatzung"} · endet spätestens {fmtTime(live.expiresAt, TZ)}</div>
        </div>
        <Btn variant="danger" className="min-h-12" onClick={stop}>Beenden</Btn>
      </div>
      {err && <p className="mt-1 text-sm text-red-700 dark:text-red-300">{err}</p>}
      <button type="button" className="mt-1 text-xs underline" onClick={onInfo}>Hinweise</button>
    </section>
  );
}

function LocationRequestCard({ id, req, minutes, onDone }: { id: string; req: NonNullable<CrewTransportDto["locationRequest"]>; minutes: number; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seenRef = useRef(false);
  const act = useCallback((body: object) => crewFetch(id, `/location-requests/${req.id}`, { method: "POST", body: JSON.stringify(body) }), [id, req.id]);
  useEffect(() => {
    if (seenRef.current || req.status !== "SENT") return;
    seenRef.current = true;
    void act({ action: "seen" }).catch(() => {});
    try { navigator.vibrate?.([200, 100, 200]); } catch {}
  }, [act, req.status]);
  const share = async () => {
    setBusy(true);
    setErr(null);
    try {
      await act({ action: "accept" });
      // Standortbestimmung erst NACH ausdrücklicher Zustimmung, frische Messung
      const pos = await new Promise<GeolocationPosition>((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, maximumAge: 0, timeout: 25_000 }));
      await act({ action: "fulfill", lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy, capturedAt: new Date(pos.timestamp).toISOString() });
      onDone();
    } catch (e) {
      const msg = (e as GeolocationPositionError).code === 1 ? "Standortberechtigung verweigert" : (e as Error).message || "Standort nicht bestimmbar";
      setErr(msg);
      await act({ action: "fail", reason: msg }).catch(() => {});
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <section role="alert" className="rounded-2xl border-4 border-sky-600 bg-sky-50 p-4 dark:bg-sky-950">
      <h2 className="text-lg font-bold">📍 Standortanfrage des MOC</h2>
      <p className="text-sm">Das MOC bittet um die <b>einmalige</b> Übermittlung Ihres aktuellen Standorts.</p>
      {req.reason && <p className="mt-1 text-sm"><b>Grund:</b> {req.reason}</p>}
      <p className="mt-1 text-sm">Ihr Standort wird einmalig übermittelt und ist für maximal {minutes} Minuten sichtbar. Es erfolgt keine dauerhafte Ortung. Ablehnen ist ohne Nachteile möglich.</p>
      <p className="text-xs text-slate-600 dark:text-slate-300">Anfrage gültig bis {fmtTime(req.expiresAt, TZ)} Uhr.</p>
      {err && <p className="mt-1 text-sm text-red-700">{err}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Btn variant="primary" className="min-h-12" disabled={busy} onClick={share}>{busy ? "Wird bestimmt …" : "Einmalig Standort teilen"}</Btn>
        <Btn className="min-h-12" disabled={busy} onClick={async () => { await act({ action: "decline" }).catch(() => {}); onDone(); }}>Ablehnen</Btn>
      </div>
    </section>
  );
}
