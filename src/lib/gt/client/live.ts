"use client";
/**
 * Echtzeit für das MOC: SSE-Stream + Vollabgleich.
 *  - Jede Änderung → Liste neu laden (wenige Dutzend Transporte, robust)
 *  - Heartbeat-Überwachung: > 40 s ohne Lebenszeichen ⇒ „Verbindung unterbrochen“,
 *    Daten werden als veraltet gekennzeichnet, automatischer Neuaufbau
 *  - Nach jedem (Wieder-)Verbindungsaufbau vollständiger Abgleich ⇒ keine
 *    verpassten Änderungen
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { NotificationItem, TransportSummary } from "@/lib/gt/dto";

export type ConnState = "connecting" | "live" | "reconnecting" | "revoked";

export function useLiveTransports(onPush?: (kind: "message" | "emergency", eventId: string) => void) {
  const [transports, setTransports] = useState<TransportSummary[] | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[] | null>(null);
  const [conn, setConn] = useState<ConnState>("connecting");
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [serverOffset, setServerOffset] = useState(0);
  const lastBeat = useRef(0);
  const pushRef = useRef(onPush);
  useEffect(() => {
    pushRef.current = onPush;
  }, [onPush]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    try {
      const [a, n] = await Promise.all([
        fetch("/api/gt/transports?scope=active", { cache: "no-store" }),
        fetch("/api/gt/notifications?filter=unread", { cache: "no-store" }),
      ]);
      if (a.status === 401 || a.status === 403) {
        setConn("revoked");
        return;
      }
      if (!a.ok || !n.ok) throw new Error("Abruf fehlgeschlagen");
      const aj = (await a.json()) as { transports: TransportSummary[]; serverTime: string };
      const nj = (await n.json()) as { items: NotificationItem[] };
      setTransports(aj.transports);
      setNotifications(nj.items);
      setServerOffset(Date.parse(aj.serverTime) - Date.now());
      setLastSync(Date.now());
    } catch {
      /* Anzeige bleibt, wird als veraltet markiert */
    }
  }, []);

  const scheduleReload = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void reload(), 250);
  }, [reload]);

  useEffect(() => {
    let es: EventSource | null = null;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    lastBeat.current = Date.now();
    const connect = () => {
      if (closed) return;
      es = new EventSource("/api/gt/stream");
      const beat = () => {
        lastBeat.current = Date.now();
      };
      es.addEventListener("hello", () => {
        beat();
        setConn("live");
        void reload();
      });
      es.addEventListener("heartbeat", beat);
      for (const k of ["transport", "ack"]) es.addEventListener(k, () => { beat(); scheduleReload(); });
      for (const k of ["message", "emergency"] as const) {
        es.addEventListener(k, (ev) => {
          beat();
          scheduleReload();
          try {
            pushRef.current?.(k, JSON.parse((ev as MessageEvent).data).eventId);
          } catch {}
        });
      }
      es.addEventListener("revoked", () => {
        setConn("revoked");
        es?.close();
      });
      es.onerror = () => {
        setConn((c) => (c === "revoked" ? c : "reconnecting"));
        es?.close();
        if (retry) clearTimeout(retry);
        retry = setTimeout(connect, 3000);
      };
    };
    connect();
    const watchdog = setInterval(() => {
      if (Date.now() - lastBeat.current > 40_000) {
        setConn((c) => (c === "revoked" ? c : "reconnecting"));
        es?.close();
        lastBeat.current = Date.now();
        connect();
      }
    }, 5000);
    // Sicherheitsnetz: alle 60 s Vollabgleich (Warnungen, Verweildauern)
    const safety = setInterval(() => void reload(), 60_000);
    return () => {
      closed = true;
      es?.close();
      clearInterval(watchdog);
      clearInterval(safety);
      if (retry) clearTimeout(retry);
    };
  }, [reload, scheduleReload]);

  return { transports, notifications, conn, lastSync, reload, serverOffset };
}

export async function ackEvents(eventIds: string[]) {
  const r = await fetch("/api/gt/ack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eventIds }) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? "Kenntnisnahme fehlgeschlagen");
}

export async function mocPost(path: string, body: unknown, method = "POST") {
  const r = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? "Aktion fehlgeschlagen");
  return j;
}

export function mocEvent(type: string, payload: unknown, occurredAt?: Date | null) {
  return { id: crypto.randomUUID(), type, occurredAt: (occurredAt ?? new Date()).toISOString(), payload };
}
