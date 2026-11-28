"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NotificationItem, TransportSummary } from "@/lib/gt/dto";
import { GROUP_LABELS, GROUP_ORDER, type DashboardGroup } from "@/lib/gt/domain/warnings";
import { CHANNEL_LABELS, INTERRUPTION_REASON_LABELS, PHASE_LABELS, STATUS_LABELS, type Channel, type StatusCode } from "@/lib/gt/domain/catalog";
import { fmtDuration, fmtRelativeDay, fmtTime } from "@/lib/gt/domain/time";
import { REQUEST_STATE_LABELS } from "@/lib/gt/describe";
import { ackEvents, useLiveTransports } from "@/lib/gt/client/live";
import { audioState, loadPrefs, notify, savePrefs, unlockAudio, playMessage, playEmergency, type SoundState } from "@/lib/gt/client/sound";
import { Btn, StatusBadge, useNow } from "@/components/gt/ui";

const TransportMap = dynamic(() => import("@/components/gt/TransportMap").then((m) => m.TransportMap), { ssr: false, loading: () => <div className="grid h-full place-items-center text-slate-500">Karte wird geladen …</div> });

type View = "list" | "map" | "combined";
type Popup = { item: NotificationItem; until: number };

export function LiveDashboard({ popupSeconds, tileUrl, attribution }: { popupSeconds: number; tileUrl: string; attribution: string }) {
  const now = useNow(1000);
  const [prefs, setPrefs] = useState(() => ({ enabled: true, volume: 0.7 }));
  const [sound, setSound] = useState<SoundState>("blocked");
  const prefsRef = useRef(prefs);
  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);
  const onPush = useCallback((kind: "message" | "emergency", eventId: string) => {
    notify(kind, eventId, prefsRef.current);
  }, []);
  const { transports, notifications: loadedNotifications, conn, lastSync, reload } = useLiveTransports(onPush);
  const notifications = useMemo(() => loadedNotifications ?? [], [loadedNotifications]);
  const [view, setView] = useState<View>("combined");
  const [control, setControl] = useState(false);
  const [filter, setFilter] = useState<DashboardGroup | "ALL">("ALL");
  const [q, setQ] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(["INTERRUPTED", "PREPARED"]));
  const [selected, setSelected] = useState<string | null>(null);
  const [popups, setPopups] = useState<Popup[]>([]);
  const known = useRef<Set<string> | null>(null);

  // Einstellungen (pro Gerät) laden
  useEffect(() => {
    const p = loadPrefs();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefs(p);
    setSound(audioState(p));
  }, []);

  // Neue Mitteilungen → Popup (Notfälle separat, dauerhaft bis Kenntnisnahme)
  useEffect(() => {
    // Erst nach dem ersten echten Abruf: bereits vorhandene Meldungen nicht als Popup
    if (!loadedNotifications) return;
    if (known.current === null) {
      known.current = new Set(notifications.map((n) => n.eventId));
      return;
    }
    const fresh = notifications.filter((n) => !known.current!.has(n.eventId));
    fresh.forEach((n) => known.current!.add(n.eventId));
    const msgs = fresh.filter((n) => n.type === "MESSAGE");
    if (msgs.length) {
      setPopups((p) => [...p, ...msgs.map((item) => ({ item, until: Date.now() + popupSeconds * 1000 }))]);
      msgs.forEach((m) => notify("message", m.eventId, prefsRef.current));
    }
    fresh.filter((n) => n.type !== "MESSAGE").forEach((n) => notify("emergency", n.eventId, prefsRef.current));
  }, [loadedNotifications, notifications, popupSeconds]);

  // Popups laufen ab (Mitteilung bleibt ungelesen im Benachrichtigungscenter)
  const visiblePopups = popups.filter((p) => p.until > now && !notifications.every((n) => n.eventId !== p.item.eventId));
  const openEmergencies = notifications.filter((n) => n.type !== "MESSAGE" && n.acks.length === 0);

  // Notfallton wiederholen, solange unbestätigt (alle 60 s)
  useEffect(() => {
    if (!openEmergencies.length) return;
    const t = setInterval(() => {
      if (prefsRef.current.enabled && sound === "on") playEmergency(prefsRef.current.volume);
    }, 60_000);
    return () => clearInterval(t);
  }, [openEmergencies.length, sound]);

  const enableSound = async () => {
    const ok = await unlockAudio();
    const p = { ...prefs, enabled: true };
    setPrefs(p);
    savePrefs(p);
    setSound(ok ? "on" : "blocked");
  };

  const stale = conn !== "live" || !lastSync || now - lastSync > 90_000;
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (transports ?? []).filter((t) => (filter === "ALL" || t.group === filter) && (!needle || [t.caseId, t.reference, t.callSign, t.organization.name].some((x) => x?.toLowerCase().includes(needle))));
  }, [transports, filter, q]);
  const groups = GROUP_ORDER.map((g) => ({ g, items: list.filter((t) => t.group === g) })).filter((x) => x.items.length);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of transports ?? []) c[t.group] = (c[t.group] ?? 0) + 1;
    return c;
  }, [transports]);
  const unread = notifications.filter((n) => n.type === "MESSAGE" && !n.acks.length).length;

  const toggleControl = async () => {
    const next = !control;
    setControl(next);
    try {
      if (next && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!next && document.fullscreenElement) await document.exitFullscreen();
    } catch {}
  };

  return (
    <div className={control ? "fixed inset-0 z-[2500] overflow-auto bg-slate-100 p-3 text-[1.15rem] dark:bg-slate-950" : ""}>
      {/* Steuerleiste */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h1 className="mr-2 text-2xl font-bold">Bodentransporte Live</h1>
        <ConnBadge conn={conn} stale={stale} lastSync={lastSync} now={now} />
        <SoundControl state={sound} prefs={prefs} onEnable={enableSound} onToggle={() => { const p = { ...prefs, enabled: !prefs.enabled }; setPrefs(p); savePrefs(p); setSound(p.enabled ? audioState(p) : "off"); }} onVolume={(v) => { const p = { ...prefs, volume: v }; setPrefs(p); savePrefs(p); }} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Link href="/bodentransporte/meldungen" className="relative rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold dark:border-slate-600 dark:bg-slate-800">
            Meldungen{unread > 0 && <span className="ml-1 rounded-full bg-red-700 px-2 text-white">{unread}</span>}
          </Link>
          <div className="flex overflow-hidden rounded-lg border border-slate-300 dark:border-slate-600" role="group" aria-label="Ansicht">
            {(["list", "combined", "map"] as View[]).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} className={`px-3 py-2 text-sm font-semibold ${view === v ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "bg-white dark:bg-slate-800"}`}>
                {v === "list" ? "Übersicht" : v === "map" ? "Karte" : "Kombiniert"}
              </button>
            ))}
          </div>
          <Btn onClick={toggleControl}>{control ? "Leitstellenmodus beenden" : "⛶ Leitstellenmodus"}</Btn>
          {!control && <Link href="/bodentransporte/neu" className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white">+ Auftrag vorbereiten</Link>}
        </div>
      </div>

      {/* Filter */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Suche Fall-ID, Fahrzeug, Organisation …" className="min-h-10 w-64 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-600 dark:bg-slate-800" />
        <FilterChip active={filter === "ALL"} onClick={() => setFilter("ALL")}>Alle ({transports?.length ?? 0})</FilterChip>
        {GROUP_ORDER.filter((g) => counts[g]).map((g) => (
          <FilterChip key={g} active={filter === g} onClick={() => setFilter(g)} tone={g === "EMERGENCY" ? "red" : undefined}>{GROUP_LABELS[g]} ({counts[g]})</FilterChip>
        ))}
      </div>

      {stale && transports && (
        <div role="alert" className="mb-3 rounded-lg border-2 border-amber-500 bg-amber-50 p-2 text-sm font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          ⚠ Echtzeitverbindung {conn === "revoked" ? "beendet (Berechtigung)" : "unterbrochen"} – angezeigte Daten Stand {lastSync ? fmtTime(lastSync) : "unbekannt"}. {conn !== "revoked" && "Automatischer Neuaufbau läuft …"}
          <button type="button" className="ml-2 underline" onClick={() => void reload()}>Jetzt neu laden</button>
        </div>
      )}

      {!transports ? (
        <p className="text-slate-500">Lade laufende Transporte …</p>
      ) : (
        <div className={view === "combined" ? "grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]" : ""}>
          {view !== "map" && (
            <div className="space-y-4">
              {groups.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500">Keine laufenden Transporte{filter !== "ALL" || q ? " für diesen Filter" : ""}.</p>}
              {groups.map(({ g, items }) => (
                <section key={g}>
                  <button type="button" onClick={() => setCollapsed((c) => { const n = new Set(c); if (n.has(g)) n.delete(g); else n.add(g); return n; })} className={`mb-2 flex w-full items-center gap-2 text-left text-sm font-bold uppercase tracking-wide ${g === "EMERGENCY" ? "text-red-700 dark:text-red-300" : "text-slate-600 dark:text-slate-300"}`} aria-expanded={!collapsed.has(g)}>
                    <span>{collapsed.has(g) ? "▸" : "▾"}</span>{GROUP_LABELS[g]} <span className="rounded-full bg-slate-200 px-2 dark:bg-slate-700">{items.length}</span>
                  </button>
                  {!collapsed.has(g) && (
                    <div className={`grid gap-3 ${view === "list" ? "md:grid-cols-2 2xl:grid-cols-3" : "lg:grid-cols-1 2xl:grid-cols-2"}`}>
                      {items.map((t) => <TransportCard key={t.id} t={t} now={now} selected={selected === t.id} onSelect={() => setSelected(t.id)} big={control} />)}
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
          {view !== "list" && (
            <div className={view === "map" ? "h-[75vh]" : "h-[70vh] xl:sticky xl:top-3"}>
              <TransportMap transports={list} now={now} tileUrl={tileUrl} attribution={attribution} selectedId={selected} onSelect={setSelected} />
            </div>
          )}
        </div>
      )}

      {/* Popups für reguläre Mitteilungen */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[2600] flex w-[26rem] max-w-[calc(100vw-2rem)] flex-col gap-2" aria-live="polite">
        {visiblePopups.slice(-5).map((p) => (
          <MessagePopup key={p.item.eventId} p={p} now={now} total={popupSeconds * 1000} onClose={() => setPopups((x) => x.filter((y) => y.item.eventId !== p.item.eventId))} onAck={async () => { await ackEvents([p.item.eventId]).catch(() => {}); setPopups((x) => x.filter((y) => y.item.eventId !== p.item.eventId)); void reload(); }} />
        ))}
        {visiblePopups.length > 5 && <div className="pointer-events-auto rounded-lg bg-slate-800 p-2 text-center text-sm text-white">+ {visiblePopups.length - 5} weitere – siehe Meldungen</div>}
      </div>

      {/* Notfallalarm – bleibt bis zur ausdrücklichen Kenntnisnahme */}
      {openEmergencies.length > 0 && <EmergencyAlarm items={openEmergencies} transports={transports ?? []} now={now} soundOn={sound === "on"} onEnableSound={enableSound} onAck={async (ids) => { await ackEvents(ids).catch((e) => alert(e.message)); void reload(); }} />}
    </div>
  );
}

function FilterChip({ active, onClick, children, tone }: { active: boolean; onClick: () => void; children: React.ReactNode; tone?: "red" }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-full border px-3 py-1 text-sm ${active ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900" : tone === "red" ? "border-red-700 font-bold text-red-700 dark:text-red-300" : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800"}`}>
      {children}
    </button>
  );
}

function ConnBadge({ conn, stale, lastSync, now }: { conn: string; stale: boolean; lastSync: number | null; now: number }) {
  if (stale) return <span className="rounded-full border-2 border-amber-600 px-3 py-1 text-xs font-bold text-amber-800 dark:text-amber-200">◌ {conn === "connecting" ? "verbinde …" : "Verbindung unterbrochen"}</span>;
  return <span className="rounded-full border-2 border-emerald-700 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-200" title={lastSync ? `Abgleich vor ${fmtDuration(now - lastSync)}` : ""}>● Live</span>;
}

function SoundControl({ state, prefs, onEnable, onToggle, onVolume }: { state: SoundState; prefs: { enabled: boolean; volume: number }; onEnable: () => void; onToggle: () => void; onVolume: (v: number) => void }) {
  return (
    <span className="flex items-center gap-2 rounded-full border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-800">
      {state === "on" && <span className="font-bold text-emerald-800 dark:text-emerald-300">🔔 Ton aktiv</span>}
      {state === "off" && <span className="font-bold text-slate-600">🔕 Ton aus</span>}
      {state === "blocked" && <button type="button" onClick={onEnable} className="font-bold text-red-700 underline dark:text-red-300">🔇 Ton blockiert – klicken zum Aktivieren</button>}
      <input type="range" min={0.1} max={1} step={0.1} value={prefs.volume} onChange={(e) => onVolume(Number(e.target.value))} aria-label="Lautstärke" className="w-16" />
      <button type="button" className="underline" onClick={() => { if (state !== "on") onEnable(); else playMessage(prefs.volume); }}>Test</button>
      <button type="button" className="underline" onClick={() => { if (state !== "on") onEnable(); else playEmergency(prefs.volume); }}>Notfallton</button>
      <button type="button" className="underline" onClick={onToggle}>{prefs.enabled ? "aus" : "an"}</button>
    </span>
  );
}

export function TransportCard({ t, now, selected, onSelect, big }: { t: TransportSummary; now: number; selected?: boolean; onSelect?: () => void; big?: boolean }) {
  const since = t.statusAt ? now - Date.parse(t.statusAt) : null;
  const emergency = t.emergencies.length > 0;
  const live = t.locations.find((l) => l.kind === "LIVE");
  const once = t.locations.find((l) => l.kind === "ONCE");
  return (
    <article onClick={onSelect} className={`cursor-pointer rounded-xl border-2 bg-white p-3 shadow-sm dark:bg-slate-800 ${emergency ? "animate-[pulse_2s_ease-in-out_infinite] border-red-700 ring-4 ring-red-300" : selected ? "border-slate-900 dark:border-white" : "border-slate-200 dark:border-slate-700"}`}>
      <div className="flex items-start justify-between gap-2">
        <StatusBadge status={t.status} size={big ? "xl" : "md"} />
        <div className="text-right">
          <Link href={`/bodentransporte/${t.id}`} onClick={(e) => e.stopPropagation()} className="text-lg font-bold underline-offset-2 hover:underline">{t.caseId}</Link>
          <div className="text-xs text-slate-500">{t.reference}</div>
        </div>
      </div>
      {emergency && (
        <div className="mt-2 rounded-lg bg-red-700 px-2 py-1 text-sm font-bold text-white">⚠ NOTFALL / ZIELÄNDERUNG: {t.emergencies[0].description} → {t.emergencies[0].newDestination ?? "Zielkrankenhaus noch offen"}</div>
      )}
      <div className="mt-2 text-sm">
        <b>{t.organization.name}</b> · {t.callSign ?? "Fahrzeug ?"} {t.phone && <a href={`tel:${t.phone}`} onClick={(e) => e.stopPropagation()} className="ml-1 underline">{t.phone}</a>}
      </div>
      <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-sm">
        <span className="text-slate-500">Phase</span>
        <span>{t.interruption ? <b>⏸ {INTERRUPTION_REASON_LABELS[t.interruption.reason]}</b> : t.phase ? PHASE_LABELS[t.phase.phase] : <i className="text-slate-400">nicht angegeben</i>}</span>
        <span className="text-slate-500">Im Status seit</span>
        <span>{t.statusAt ? `${fmtTime(t.statusAt)} (${fmtDuration(since!)})` : "–"}{t.statusLate && <span title="Verspätet gemeldet" className="ml-1 rounded bg-amber-200 px-1 text-xs text-amber-900">verspätet gemeldet {t.statusReceivedAt && fmtTime(t.statusReceivedAt)}</span>}</span>
        {t.interruption && (
          <>
            <span className="text-slate-500">Unterbrochen seit</span><span>{fmtRelativeDay(t.interruption.startedAt, now)}</span>
            {t.interruption.expectedResumeAt && <><span className="text-slate-500">Geplante Weiterfahrt</span><span>{fmtRelativeDay(t.interruption.expectedResumeAt, now)}</span></>}
          </>
        )}
        <span className="text-slate-500">Nächstes Ziel</span>
        <span>{t.nextDestination?.label ?? <i className="text-slate-400">unbekannt</i>}</span>
        {t.eta && t.eta.state === "ACTIVE" && (
          <>
            <span className="text-slate-500">ETA</span>
            <span>
              <b>{fmtTime(t.eta.etaAt)}</b> ({Date.parse(t.eta.etaAt) > now ? `noch ca. ${fmtDuration(Date.parse(t.eta.etaAt) - now)}` : <b className="text-amber-700">überschritten {fmtDuration(now - Date.parse(t.eta.etaAt))}</b>})
              {t.eta.previousEtaAt && <span className="ml-1 text-xs text-slate-500">{deltaText(t.eta.previousEtaAt, t.eta.etaAt)}</span>}
              <span className="block text-xs text-slate-500">aktualisiert {fmtTime(t.eta.receivedAt)}</span>
            </span>
          </>
        )}
        {t.eta && t.eta.state !== "ACTIVE" && t.eta.state !== "REACHED" && <><span className="text-slate-500">ETA</span><span className="text-slate-400 line-through">{fmtTime(t.eta.etaAt)}</span></>}
        <span className="text-slate-500">Auftrag läuft</span><span>{t.startedAt ? fmtDuration(now - Date.parse(t.startedAt)) : "noch nicht begonnen"}</span>
      </div>
      {t.lastMessage && (
        <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-900">
          <span className="text-xs text-slate-500">{fmtTime(t.lastMessage.receivedAt)} · {CHANNEL_LABELS[t.lastMessage.channel as Channel] ?? t.lastMessage.channel}</span><br />
          {t.lastMessage.text}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-1 text-xs">
        {t.unackedMessageIds.length > 0 && <Tag tone="red">✉ {t.unackedMessageIds.length} ungelesen</Tag>}
        {!t.verified && <Tag tone="amber">Selbstanmeldung – prüfen</Tag>}
        {live && <Tag tone={live.freshness === "LIVE" ? "green" : "amber"}>📍 Live {live.freshness === "LIVE" ? "aktuell" : "verzögert"}</Tag>}
        {!live && t.locationSharing.active && <Tag tone="amber">📍 Freigabe aktiv – keine aktuelle Position</Tag>}
        {once && <Tag tone="blue">◆ Einmal-Standort noch {fmtDuration(Date.parse(once.expiresAt) - now)}</Tag>}
        {t.locationRequest && ["SENT", "SEEN", "ACCEPTED", "DECLINED", "FAILED"].includes(t.locationRequest.status) && Date.parse(t.locationRequest.createdAt) > now - 30 * 60_000 && <Tag tone="blue">{REQUEST_STATE_LABELS[t.locationRequest.status]}</Tag>}
        {t.closingReport && <Tag tone="green">Abschlussmeldung ✓</Tag>}
        {t.missing.map((m) => <Tag key={m} tone="amber">fehlt: {m}</Tag>)}
        {t.hasCorrections && <Tag>korrigiert</Tag>}
        {t.warnings.filter((w) => w.code !== "UNVERIFIED" && w.code !== "KM_MISSING" && w.code !== "CLOSING_REPORT_MISSING").map((w) => <Tag key={w.code} tone="amber">⚑ {w.text}</Tag>)}
      </div>
    </article>
  );
}

function deltaText(prev: string, cur: string) {
  const d = Math.round((Date.parse(cur) - Date.parse(prev)) / 60_000);
  if (!d) return "";
  return d > 0 ? `(+${d} min ggü. vorher)` : `(${d} min ggü. vorher)`;
}

export function Tag({ children, tone }: { children: React.ReactNode; tone?: "red" | "amber" | "green" | "blue" }) {
  const c = { red: "bg-red-100 text-red-900 dark:bg-red-950 dark:text-red-200", amber: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200", green: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200", blue: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200" }[tone ?? "red"];
  return <span className={`rounded px-1.5 py-0.5 font-semibold ${tone ? c : "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200"}`}>{children}</span>;
}

function MessagePopup({ p, now, total, onClose, onAck }: { p: Popup; now: number; total: number; onClose: () => void; onAck: () => void }) {
  const left = Math.max(0, p.until - now);
  const it = p.item;
  return (
    <div className="pointer-events-auto overflow-hidden rounded-xl border-2 border-slate-900 bg-white shadow-2xl dark:border-white dark:bg-slate-800" role="status">
      <div className="h-1.5 bg-red-700 transition-all" style={{ width: `${(left / total) * 100}%` }} aria-hidden />
      <div className="p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-bold">✉ {it.caseId} · {it.organizationName} – {it.callSign}</div>
            <div className="text-xs text-slate-500">{fmtTime(it.occurredAt)}{it.receivedAt !== it.occurredAt && Math.abs(Date.parse(it.receivedAt) - Date.parse(it.occurredAt)) > 300_000 ? ` (eingegangen ${fmtTime(it.receivedAt)})` : ""} · {CHANNEL_LABELS[it.channel as Channel] ?? it.channel} · {it.status ? `Status ${it.status} ${STATUS_LABELS[it.status as StatusCode]}` : ""}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Schließen (bleibt ungelesen)" className="text-xl">×</button>
        </div>
        <p className="mt-1">{it.text}</p>
        <div className="mt-2 flex gap-2">
          <Btn variant="primary" className="min-h-9 text-sm" onClick={onAck}>Zur Kenntnis genommen</Btn>
          <Link href={`/bodentransporte/${it.transportId}`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold dark:border-slate-600">Transport öffnen</Link>
          <span className="ml-auto self-center text-xs text-slate-500">{Math.ceil(left / 1000)} s</span>
        </div>
      </div>
    </div>
  );
}

function EmergencyAlarm({ items, transports, now, soundOn, onEnableSound, onAck }: { items: NotificationItem[]; transports: TransportSummary[]; now: number; soundOn: boolean; onEnableSound: () => void; onAck: (ids: string[]) => void }) {
  return (
    <div className="fixed inset-x-0 top-0 z-[2700] max-h-[70vh] overflow-y-auto border-b-8 border-red-900 bg-red-700 p-3 text-white shadow-2xl" role="alertdialog" aria-label="Notfallmeldung">
      <div className="mx-auto max-w-6xl space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="animate-pulse text-2xl font-black">⚠ NOTFALLMELDUNG{items.length > 1 ? `EN (${items.length})` : ""}</span>
          {!soundOn && <button type="button" onClick={onEnableSound} className="rounded bg-white px-2 py-1 text-sm font-bold text-red-800">Ton ist blockiert – aktivieren</button>}
          <span className="text-sm">Bleibt sichtbar bis zur ausdrücklichen Kenntnisnahme. Kenntnisnahme ≠ erledigt.</span>
        </div>
        {items.map((n) => {
          const t = transports.find((x) => x.id === n.transportId);
          return (
            <div key={n.eventId} className="grid gap-2 rounded-xl bg-white p-3 text-slate-900 md:grid-cols-[1fr_auto]">
              <div className="grid gap-x-4 gap-y-0.5 text-sm sm:grid-cols-2">
                <div className="text-xl font-black sm:col-span-2">{n.caseId} · {n.organizationName} – {n.callSign} {n.phone && <a className="ml-2 underline" href={`tel:${n.phone}`}>📞 {n.phone}</a>}</div>
                <div className="sm:col-span-2"><b>{n.type === "EMERGENCY_UPDATE" ? "Ergänzung: " : "Beschreibung: "}</b>{n.text}</div>
                <div><b>Ursprüngliches Ziel:</b> {n.emergency?.originalDestination ?? "nicht dokumentiert"}</div>
                <div><b>Neues Zielkrankenhaus:</b> {n.emergency?.newDestination ?? <span className="font-bold text-red-700">noch offen</span>}</div>
                <div><b>Ereignis:</b> {fmtTime(n.occurredAt)} · <b>Eingang:</b> {fmtTime(n.receivedAt)} ({fmtDuration(now - Date.parse(n.receivedAt))})</div>
                <div><b>Status:</b> {n.status ? `${n.status} – ${STATUS_LABELS[n.status as StatusCode]}` : "–"} · <b>Kanal:</b> {CHANNEL_LABELS[n.channel as Channel] ?? n.channel} ({n.actorLabel})</div>
                {t?.eta?.state === "ACTIVE" && <div><b>Neue ETA:</b> {fmtTime(t.eta.etaAt)}</div>}
              </div>
              <div className="flex flex-col gap-2">
                <Btn variant="primary" className="min-h-12" onClick={() => onAck([n.eventId])}>Kenntnis genommen</Btn>
                <Link href={`/bodentransporte/${n.transportId}`} className="rounded-lg border border-slate-300 px-3 py-2 text-center text-sm font-semibold">Transport öffnen</Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
