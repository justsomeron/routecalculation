"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

type Choice = "moc" | "admin" | "partner" | "doku";

function LoginInner({ patientDocsUrl }: { patientDocsUrl: string | null }) {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Anmeldung fehlgeschlagen");
        return;
      }
      // Gewählter Bereich ist nur ein Wunsch – die Berechtigung prüft der Server.
      const target = params.get("next") ?? (choice === "admin" ? "/admin/users" : choice === "moc" ? "/arbeitsbereich?wunsch=moc" : "/arbeitsbereich");
      router.push(target);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  const cards: { id: Choice; title: string; text: string }[] = [
    { id: "doku", title: "Arzt / Medical Escort", text: "Patientendokumentation" },
    { id: "partner", title: "Bodentransportpartner", text: "Statusmeldungen – ohne Registrierung" },
    { id: "moc", title: "Medical Operations Center", text: "Bodentransporte Live, Routenkalkulation" },
    { id: "doku", title: "Clinical Management", text: "Fallprüfung in der Patientendokumentation" },
    { id: "admin", title: "Administration", text: "Benutzer, Organisationen, Einstellungen" },
  ];

  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8 dark:bg-slate-900">
      <div className="mx-auto mb-6 flex max-w-4xl items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-red-700 text-2xl font-black text-white" aria-hidden>+</span>
        <div>
          <div className="text-xl font-bold text-slate-900 dark:text-slate-100">DRK Medical Operations</div>
          <div className="text-sm text-slate-500 dark:text-slate-400">Gemeinsamer Einstieg – bitte Arbeitsbereich wählen</div>
        </div>
      </div>
      <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-[1fr_minmax(0,24rem)]">
      <div className="grid content-start gap-2">
        {cards.map((c) => (
          <button key={c.title} type="button" onClick={() => setChoice(c.id)} aria-pressed={choice === c.id} className={`rounded-xl border-2 bg-white p-4 text-left dark:bg-slate-800 ${choice === c.id ? "border-red-700" : "border-transparent hover:border-slate-300 dark:hover:border-slate-600"}`}>
            <div className="font-semibold text-slate-900 dark:text-slate-100">{c.title}</div>
            <div className="text-sm text-slate-500 dark:text-slate-400">{c.text}</div>
          </button>
        ))}
      </div>
      {choice === "doku" ? (
        <div className="rounded-xl bg-white p-8 shadow-md dark:bg-slate-800">
          <h1 className="mb-2 text-xl font-semibold text-slate-900 dark:text-slate-100">Patientendokumentation</h1>
          <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">Die Patientendokumentation ist ein eigenständiges, besonders geschütztes System mit eigener Anmeldung (inkl. Zwei-Faktor). Medizinische Daten werden hier nicht angezeigt.</p>
          {patientDocsUrl ? <a href={patientDocsUrl} className="block w-full rounded-md bg-red-700 px-4 py-2 text-center text-sm font-medium text-white hover:bg-red-800">Zur Anmeldung der Patientendokumentation</a> : <p className="text-sm text-amber-700">Adresse der Patientendokumentation ist noch nicht konfiguriert (PATIENTENDOKU_URL).</p>}
        </div>
      ) : choice === "partner" ? (
        <div className="rounded-xl bg-white p-8 shadow-md dark:bg-slate-800">
          <h1 className="mb-2 text-xl font-semibold text-slate-900 dark:text-slate-100">Bodentransportpartner</h1>
          <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">Kein Konto nötig. Bitte öffnen Sie den <b>Auftrags-Link</b> des MOC oder den <b>Organisations-Link</b> Ihrer Wache. Ihre bereits geöffneten Transporte finden Sie hier:</p>
          <Link href="/t" className="block w-full rounded-md bg-red-700 px-4 py-2 text-center text-sm font-medium text-white hover:bg-red-800">Meine Transporte auf diesem Gerät</Link>
        </div>
      ) : (
      <div className="w-full rounded-xl bg-white dark:bg-slate-800 p-8 shadow-md">
        <h1 className="mb-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
          {choice === "admin" ? "Administration" : "Medical Operations Center"}
        </h1>
        <p className="mb-6 text-sm text-slate-500 dark:text-slate-400">
          Bitte melde dich an.
        </p>
        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
              E-Mail
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
              Passwort
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
          >
            {loading ? "Anmelden…" : "Anmelden"}
          </button>
        </form>
        <div className="mt-4 text-center">
          <Link
            href="/forgot-password"
            className="text-sm text-blue-600 dark:text-blue-400 hover:underline"
          >
            Passwort vergessen?
          </Link>
        </div>
      </div>
      )}
      </div>
    </div>
  );
}

export function LoginForm({ patientDocsUrl }: { patientDocsUrl: string | null }) {
  return (
    <Suspense>
      <LoginInner patientDocsUrl={patientDocsUrl} />
    </Suspense>
  );
}
