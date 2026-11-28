"use client";
/**
 * Gemeinsame Bedienelemente Bodentransport. Status wird nie nur über Farbe
 * vermittelt: immer Nummer + Bezeichnung (+ Form). Große Tippflächen (≥ 48 px).
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { STATUS_LABELS, type StatusCode } from "@/lib/gt/domain/catalog";

export const STATUS_STYLE: Record<StatusCode, string> = {
  3: "bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-950 dark:text-amber-100 dark:border-amber-600",
  4: "bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-950 dark:text-sky-100 dark:border-sky-600",
  7: "bg-rose-100 text-rose-900 border-rose-500 dark:bg-rose-950 dark:text-rose-100 dark:border-rose-500",
  8: "bg-violet-100 text-violet-900 border-violet-400 dark:bg-violet-950 dark:text-violet-100 dark:border-violet-500",
  1: "bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-950 dark:text-emerald-100 dark:border-emerald-600",
  2: "bg-slate-200 text-slate-800 border-slate-400 dark:bg-slate-700 dark:text-slate-100 dark:border-slate-500",
};

export function StatusBadge({ status, size = "md" }: { status: number | null; size?: "sm" | "md" | "xl" }) {
  if (!status) {
    return <span className="inline-flex items-center rounded-md border border-dashed border-slate-400 px-2 py-0.5 text-sm text-slate-600 dark:text-slate-300">kein Status</span>;
  }
  const s = status as StatusCode;
  const big = size === "xl";
  return (
    <span className={`inline-flex items-center gap-2 rounded-lg border-2 font-semibold ${STATUS_STYLE[s]} ${big ? "px-3 py-1.5" : size === "sm" ? "px-1.5 py-0 text-xs" : "px-2 py-0.5 text-sm"}`}>
      <span className={`grid place-items-center rounded-md bg-white/70 font-black tabular-nums dark:bg-black/30 ${big ? "h-12 w-12 text-4xl" : size === "sm" ? "h-5 w-5 text-sm" : "h-7 w-7 text-lg"}`} aria-hidden>
        {s}
      </span>
      <span className={big ? "text-xl" : ""}>
        <span className="sr-only">Status {s}: </span>
        {STATUS_LABELS[s]}
      </span>
    </span>
  );
}

export function Btn({ variant = "default", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "primary" | "danger" | "ghost" | "emergency" }) {
  const v = {
    default: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700",
    primary: "bg-red-700 text-white hover:bg-red-800 border border-red-700",
    danger: "border-2 border-red-700 bg-white text-red-700 hover:bg-red-50 dark:bg-slate-900 dark:text-red-300",
    ghost: "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700",
    emergency: "border-2 border-red-700 bg-red-50 text-red-800 hover:bg-red-100 dark:bg-red-950 dark:text-red-200",
  }[variant];
  return <button type="button" {...p} className={`min-h-11 rounded-lg px-4 font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`} />;
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700 dark:text-slate-200">
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  );
}

export const inputCls = "min-h-11 w-full rounded-lg border border-slate-400 bg-white px-3 text-base font-normal text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Uhrzeitwahl: Stunde und Minute jeweils mit eigenen Pfeiltasten (▲▼),
 * zusätzlich direkte Eingabe. Keine festen ±-Schnelltasten.
 * mode "future": Zeit vor „jetzt“ → automatisch Folgetag (ETA).
 * mode "past": Zeit nach „jetzt“ → Vortag (Ereigniszeit, z. B. nach Mitternacht).
 */
export function ClockPicker({ value, onChange, mode, label }: { value: Date; onChange: (d: Date) => void; mode: "future" | "past"; label: string }) {
  const h = value.getHours();
  const m = value.getMinutes();
  const set = (nh: number, nm: number, dayShift?: number) => {
    const now = new Date();
    const d = new Date(value);
    d.setHours(((nh % 24) + 24) % 24, ((nm % 60) + 60) % 60, 0, 0);
    if (dayShift !== undefined) d.setDate(d.getDate() + dayShift);
    else {
      const base = new Date(now);
      base.setHours(d.getHours(), d.getMinutes(), 0, 0);
      if (mode === "future" && base.getTime() < now.getTime() - 5 * 60_000) base.setDate(base.getDate() + 1);
      if (mode === "past" && base.getTime() > now.getTime() + 2 * 60_000) base.setDate(base.getDate() - 1);
      d.setTime(base.getTime());
    }
    onChange(d);
  };
  const today = new Date();
  const diff = Math.round((new Date(value).setHours(0, 0, 0, 0) - new Date(today).setHours(0, 0, 0, 0)) / 86_400_000);
  const dayLabel = diff === 0 ? "heute" : diff === 1 ? "morgen" : diff === -1 ? "gestern" : value.toLocaleDateString("de-DE");
  const col = (val: number, inc: () => void, dec: () => void, onType: (n: number) => void, name: string, max: number) => (
    <div className="flex flex-col items-center gap-1">
      <button type="button" onClick={inc} aria-label={`${name} erhöhen`} className="h-12 w-16 rounded-lg border border-slate-300 bg-white text-2xl active:bg-slate-100 dark:border-slate-600 dark:bg-slate-800">▲</button>
      <input
        inputMode="numeric"
        aria-label={name}
        value={pad(val)}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, "").slice(-2));
          if (Number.isFinite(n) && n <= max) onType(n);
        }}
        onFocus={(e) => e.target.select()}
        className="h-14 w-16 rounded-lg border border-slate-400 bg-white text-center text-3xl font-bold tabular-nums dark:border-slate-600 dark:bg-slate-900"
      />
      <button type="button" onClick={dec} aria-label={`${name} verringern`} className="h-12 w-16 rounded-lg border border-slate-300 bg-white text-2xl active:bg-slate-100 dark:border-slate-600 dark:bg-slate-800">▼</button>
      <span className="text-xs text-slate-500">{name}</span>
    </div>
  );
  return (
    <fieldset className="flex flex-col items-center gap-2">
      <legend className="mb-1 text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</legend>
      <div className="flex items-start gap-2">
        {col(h, () => set(h + 1, m), () => set(h - 1, m), (n) => set(n, m), "Stunde", 23)}
        <span className="pt-14 text-3xl font-bold">:</span>
        {col(m, () => set(h, m + 1), () => set(h, m - 1), (n) => set(h, n), "Minute", 59)}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold dark:bg-slate-700">{dayLabel}</span>
        <button type="button" className="underline" onClick={() => set(h, m, -1)}>Tag −1</button>
        <button type="button" className="underline" onClick={() => set(h, m, 1)}>Tag +1</button>
      </div>
    </fieldset>
  );
}

/** Ereigniszeit: standardmäßig „jetzt“, bei Bedarf anpassen (verspätete Meldung). */
export function EventTimeField({ value, onChange }: { value: Date | null; onChange: (d: Date | null) => void }) {
  const [open, setOpen] = useState(value !== null);
  if (!open || value === null) {
    return (
      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800">
        <span>Ereigniszeit: <b>jetzt</b></span>
        <button type="button" className="font-semibold text-red-700 underline dark:text-red-300" onClick={() => { setOpen(true); onChange(new Date()); }}>
          Zeit anpassen
        </button>
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-slate-300 p-3 dark:border-slate-600">
      <ClockPicker label="Tatsächliche Ereigniszeit" value={value ?? new Date()} onChange={onChange} mode="past" />
      <div className="mt-2 text-center">
        <button type="button" className="text-sm underline" onClick={() => { setOpen(false); onChange(null); }}>Zurück auf „jetzt“</button>
      </div>
    </div>
  );
}

/** Zeitpunkt-Hook: liefert alle n ms eine neue Zeit (für Countdowns/Verweildauer). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function Modal({ title, onClose, children, tone = "default" }: { title: string; onClose: () => void; children: React.ReactNode; tone?: "default" | "emergency" }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[3000] flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className={`max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl dark:bg-slate-900 ${tone === "emergency" ? "border-t-8 border-red-700" : ""}`}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Schließen" className="h-10 w-10 rounded-lg text-2xl hover:bg-slate-100 dark:hover:bg-slate-800">×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

const noopSubscribe = () => () => {};
/** Liest einen nur im Browser verfügbaren Wert (localStorage, URL-Fragment) ohne Hydration-Konflikt. */
export function useClientValue(read: () => string | null): string | null {
  return useSyncExternalStore(noopSubscribe, read, () => null);
}
