"use client";
/**
 * Kartenansicht MOC (Leaflet + OpenStreetMap-Kacheln bzw. eigener Kachelserver).
 * Standortarten sind eindeutig unterscheidbar – nicht nur über Farbe:
 *  ● Live (aktuell)  ◐ Live verzögert  ◆ einmalig übermittelt (mit Restsichtbarkeit)
 * Genauigkeit als Kreis. Keine Routen, kein Verlauf.
 */
import { useEffect, useMemo } from "react";
import { MapContainer, TileLayer, Marker, Circle, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { TransportSummary, LocationDto } from "@/lib/gt/dto";
import { fmtDuration, fmtTime } from "@/lib/gt/domain/time";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function icon(loc: LocationDto, status: number | null, emergency: boolean, selected: boolean) {
  const color = emergency ? "#b91c1c" : loc.kind === "ONCE" ? "#0369a1" : loc.freshness === "LIVE" ? "#15803d" : "#b45309";
  const shape = loc.kind === "ONCE" ? "transform:rotate(45deg);border-radius:6px" : "border-radius:50%";
  const dashed = loc.freshness === "DELAYED" ? "border-style:dashed" : "";
  const size = selected ? 38 : 32;
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;background:${color};${shape};border:3px solid #fff;${dashed};box-shadow:0 1px 4px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center"><span style="${loc.kind === "ONCE" ? "transform:rotate(-45deg);" : ""}color:#fff;font-weight:900;font-size:15px">${status ?? "?"}</span></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function Fit({ points }: { points: [number, number][] }) {
  const map = useMap();
  const key = points.map((p) => p.join(",")).join("|");
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView(points[0], Math.max(map.getZoom(), 12));
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 14 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

export function TransportMap({ transports, now, tileUrl, attribution, selectedId, onSelect, height = "100%" }: { transports: TransportSummary[]; now: number; tileUrl: string; attribution: string; selectedId?: string | null; onSelect?: (id: string) => void; height?: string }) {
  const items = useMemo(() => transports.flatMap((t) => t.locations.filter((l) => Date.parse(l.expiresAt) > now).map((l) => ({ t, l }))), [transports, now]);
  const points = items.map(({ l }) => [l.lat, l.lng] as [number, number]);
  return (
    <div style={{ height }} className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
      <MapContainer center={[51.1657, 10.4515]} zoom={6} style={{ height: "100%", width: "100%" }} scrollWheelZoom>
        <TileLayer url={tileUrl} attribution={attribution} />
        <Fit points={points} />
        {items.map(({ t, l }) => (
          <span key={t.id + l.kind}>
            <Circle center={[l.lat, l.lng]} radius={Math.max(5, l.accuracyM)} pathOptions={{ color: l.kind === "ONCE" ? "#0369a1" : "#15803d", weight: 1, fillOpacity: 0.08, dashArray: l.kind === "ONCE" ? "4 4" : undefined }} />
            <Marker position={[l.lat, l.lng]} icon={icon(l, t.status, t.emergencies.length > 0, selectedId === t.id)} eventHandlers={{ click: () => onSelect?.(t.id) }}>
              <Tooltip direction="top" offset={[0, -16]} opacity={0.95}>
                <div
                  dangerouslySetInnerHTML={{
                    __html: [
                      `<b>${esc(t.caseId)}</b> · ${esc(t.organization.name)} – ${esc(t.callSign ?? "")}`,
                      `Status ${t.status ?? "–"}${t.nextDestination ? ` · Ziel: ${esc(t.nextDestination.label ?? "")}` : ""}${t.eta?.state === "ACTIVE" ? ` · ETA ${fmtTime(t.eta.etaAt)}` : ""}`,
                      l.kind === "ONCE"
                        ? `<b>Einmalig übermittelter Standort</b> (Momentaufnahme)<br/>Erfasst ${fmtTime(l.capturedAt)} · ±${Math.round(l.accuracyM)} m<br/>Sichtbar bis ${fmtTime(l.expiresAt)} (noch ${fmtDuration(Date.parse(l.expiresAt) - now)})`
                        : `<b>Live-Standort ${l.freshness === "LIVE" ? "aktuell" : "VERZÖGERT"}</b><br/>Letzte Aktualisierung vor ${fmtDuration(now - Date.parse(l.capturedAt))} · ±${Math.round(l.accuracyM)} m`,
                      "Gerätestandort – nicht zwingend Fahrzeugstandort",
                    ].join("<br/>"),
                  }}
                />
              </Tooltip>
            </Marker>
          </span>
        ))}
      </MapContainer>
      <div className="pointer-events-none absolute bottom-2 left-2 z-[1000] rounded-lg bg-white/95 px-2 py-1 text-xs shadow dark:bg-slate-800/95">
        <span className="mr-3">● Live</span><span className="mr-3">◌ Live verzögert</span><span className="mr-3">◆ einmalig</span>
        {items.length === 0 && <b>Keine freigegebenen Standorte</b>}
      </div>
    </div>
  );
}
