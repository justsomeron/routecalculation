"use client";

import { useCallback, useEffect, useState } from "react";
import { fmtDateTime } from "@/lib/gt/domain/time";
import { mocPost } from "@/lib/gt/client/live";
import { Btn, Field, inputCls } from "@/components/gt/ui";

type Org = {
  id: string;
  name: string;
  type: string;
  city: string | null;
  parent: { id: string; name: string } | null;
  gtVehicles: { id: string; callSign: string; defaultPhone: string | null }[];
  gtAccessLinks: { id: string; label: string; createdAt: string; expiresAt: string | null; revokedAt: string | null; useCount: number; lastUsedAt: string | null }[];
};

/** Organisations-Links: Zugang für Transportpartner ohne Registrierung. */
export function AccessLinks() {
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [q, setQ] = useState("");
  const [shown, setShown] = useState<{ orgId: string; url: string } | null>(null);
  const [days, setDays] = useState(180);
  const load = useCallback(async () => {
    const r = await fetch("/api/gt/organizations", { cache: "no-store" });
    setOrgs((await r.json()).organizations ?? []);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const create = async (o: Org) => {
    try {
      const r = (await mocPost("/api/gt/access-links", { organizationId: o.id, label: o.name, validDays: days })) as { path: string };
      setShown({ orgId: o.id, url: `${location.origin}${r.path}` });
      void load();
    } catch (e) {
      alert((e as Error).message);
    }
  };
  const revoke = async (id: string, devices: boolean) => {
    if (!confirm(devices ? "Link widerrufen UND alle darüber angemeldeten Geräte sperren?" : "Link widerrufen? Bereits laufende Transporte behalten ihren Gerätezugang.")) return;
    await mocPost(`/api/gt/access-links/${id}${devices ? "?devices=1" : ""}`, undefined, "DELETE").catch((e) => alert(e.message));
    void load();
  };
  const list = (orgs ?? []).filter((o) => !q || o.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Zugänge für Transportpartner</h1>
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-700 dark:bg-slate-800">
        <p><b>Ohne Registrierung:</b> Jede Organisation erhält einen geheimen <b>Organisations-Link</b>. Wer ihn öffnet, kann für diese Organisation Transporte mit Fall-ID anmelden und erhält auf dem Gerät Zugang <b>nur</b> zum eigenen Transport. Vom MOC vorbereitete Aufträge erhalten zusätzlich einen eigenen <b>Auftrags-Link</b>.</p>
        <p className="mt-1">Links werden nur einmal angezeigt (gespeichert wird nur ein Hash), sind befristet und jederzeit widerrufbar. Bitte nur über vertrauliche Wege an die Wache/Leitstelle der Organisation weitergeben. Selbstanmeldungen erscheinen im MOC als „prüfen“.</p>
        <div className="mt-2 flex items-end gap-2"><Field label="Gültigkeit neuer Links (Tage)"><input type="number" min={1} max={365} className={inputCls + " w-28"} value={days} onChange={(e) => setDays(Number(e.target.value))} /></Field></div>
      </div>
      <input className={inputCls + " max-w-sm"} placeholder="Organisation suchen" value={q} onChange={(e) => setQ(e.target.value)} />
      {!orgs ? <p>Lade …</p> : (
        <ul className="space-y-2">
          {list.map((o) => (
            <li key={o.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <b>{o.name}</b>
                <span className="text-sm text-slate-500">{o.city}{o.parent ? ` · gehört zu ${o.parent.name}` : ""}</span>
                <span className="text-xs text-slate-500">{o.gtVehicles.length} Fahrzeug(e): {o.gtVehicles.map((v) => v.callSign).join(", ") || "–"}</span>
                <Btn className="ml-auto min-h-9 text-sm" onClick={() => create(o)}>Organisations-Link erzeugen</Btn>
              </div>
              {shown?.orgId === o.id && (
                <div className="mt-2 rounded-lg bg-emerald-50 p-2 text-sm dark:bg-emerald-950">
                  Neuer Link (nur jetzt sichtbar): <input readOnly className={inputCls} value={shown.url} onFocus={(e) => e.target.select()} />
                  <Btn className="mt-1 min-h-9 text-sm" onClick={() => navigator.clipboard?.writeText(shown.url)}>Kopieren</Btn>
                </div>
              )}
              {o.gtAccessLinks.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm">
                  {o.gtAccessLinks.map((l) => (
                    <li key={l.id} className={l.revokedAt ? "text-slate-400 line-through" : ""}>
                      Link vom {fmtDateTime(l.createdAt)} · {l.useCount}× genutzt{l.lastUsedAt ? ` (zuletzt ${fmtDateTime(l.lastUsedAt)})` : ""} · {l.revokedAt ? `widerrufen ${fmtDateTime(l.revokedAt)}` : l.expiresAt ? `gültig bis ${fmtDateTime(l.expiresAt)}` : "unbefristet"}
                      {!l.revokedAt && <><button type="button" className="ml-2 underline" onClick={() => revoke(l.id, false)}>widerrufen</button><button type="button" className="ml-2 underline" onClick={() => revoke(l.id, true)}>+ Geräte sperren</button></>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
