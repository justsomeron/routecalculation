"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { NotificationItem } from "@/lib/gt/dto";
import { CHANNEL_LABELS, type Channel } from "@/lib/gt/domain/catalog";
import { fmtDateTime } from "@/lib/gt/domain/time";
import { ackEvents } from "@/lib/gt/client/live";
import { Btn } from "@/components/gt/ui";

/** Benachrichtigungscenter: ungelesene + bestätigte Meldungen, Notfälle, Kenntnisnahmehistorie. */
export function NotificationCenter() {
  const [filter, setFilter] = useState<"unread" | "all">("unread");
  const [items, setItems] = useState<NotificationItem[] | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const load = useCallback(async () => {
    const r = await fetch(`/api/gt/notifications?filter=${filter}`, { cache: "no-store" });
    const j = await r.json();
    setItems(j.items ?? []);
  }, [filter]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const es = new EventSource("/api/gt/stream");
    for (const k of ["ack", "message", "emergency"]) es.addEventListener(k, () => void load());
    return () => es.close();
  }, [load]);
  const ack = async (ids: string[]) => {
    await ackEvents(ids).catch((e) => alert(e.message));
    setSel(new Set());
    void load();
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-4 text-2xl font-bold">Meldungen</h1>
        <Btn variant={filter === "unread" ? "primary" : "default"} onClick={() => setFilter("unread")}>Ungelesen</Btn>
        <Btn variant={filter === "all" ? "primary" : "default"} onClick={() => setFilter("all")}>Alle (14 Tage)</Btn>
        {sel.size > 0 && <Btn variant="primary" onClick={() => ack([...sel])}>{sel.size} zur Kenntnis nehmen</Btn>}
        <Link href="/bodentransporte" className="ml-auto underline">Live-Übersicht</Link>
      </div>
      <p className="text-sm text-slate-500">Das Schließen eines Popups markiert nichts als gelesen – nur die ausdrückliche Kenntnisnahme (mit Person und Uhrzeit), synchronisiert für alle MOC-Arbeitsplätze.</p>
      {!items ? <p>Lade …</p> : items.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-slate-500">Keine {filter === "unread" ? "ungelesenen " : ""}Meldungen.</p> : (
        <ul className="space-y-2">
          {items.map((n) => {
            const em = n.type !== "MESSAGE";
            return (
              <li key={n.eventId} className={`flex gap-3 rounded-xl border-2 bg-white p-3 dark:bg-slate-800 ${em ? "border-red-700" : n.acks.length ? "border-slate-200 dark:border-slate-700" : "border-amber-400"}`}>
                {!n.acks.length && <input type="checkbox" aria-label="Auswählen" className="mt-1 h-5 w-5" checked={sel.has(n.eventId)} onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(n.eventId); else s.delete(n.eventId); setSel(s); }} />}
                <div className="flex-1">
                  <div className="text-sm">
                    {em && <b className="mr-1 text-red-700">⚠ NOTFALL</b>}
                    <b>{n.caseId}</b> · {n.organizationName} – {n.callSign} · {n.reference}{n.transportClosed && " · (Transport abgeschlossen)"}
                  </div>
                  <div className="text-xs text-slate-500">Ereignis {fmtDateTime(n.occurredAt)} · Eingang {fmtDateTime(n.receivedAt)} · {CHANNEL_LABELS[n.channel as Channel] ?? n.channel} · {n.actorLabel}{n.status ? ` · Status ${n.status}` : ""}</div>
                  <p className="mt-1">{n.text}</p>
                  {n.emergency && <p className="text-sm">Ursprüngliches Ziel: {n.emergency.originalDestination ?? "–"} → Neues Ziel: <b>{n.emergency.newDestination ?? "noch offen"}</b></p>}
                  <div className="mt-1 text-xs">{n.acks.length ? <span className="text-emerald-700">✓ Kenntnisnahme: {n.acks.map((a) => `${a.userName} (${fmtDateTime(a.at)})`).join(", ")}</span> : <span className="font-semibold text-amber-700">ungelesen</span>}</div>
                </div>
                <div className="flex flex-col gap-2">
                  {!n.acks.length && <Btn variant="primary" className="min-h-9 text-sm" onClick={() => ack([n.eventId])}>Kenntnis genommen</Btn>}
                  <Link href={`/bodentransporte/${n.transportId}`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-center text-sm dark:border-slate-600">Transport</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
