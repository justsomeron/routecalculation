import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { workspacesFor } from "@/lib/workspaces";

export const dynamic = "force-dynamic";

/** Nach der Anmeldung: Auswahl unter den freigegebenen Arbeitsbereichen (bei nur einem: direkt weiter). */
export default async function Page({ searchParams }: PageProps<"/arbeitsbereich">) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const ws = workspacesFor(user);
  const wish = (await searchParams).wunsch;
  // Wunsch aus der Login-Auswahl nur übernehmen, wenn tatsächlich berechtigt
  if (wish === "moc" && ws.some((w) => w.id === "GROUND_TRANSPORT")) redirect("/bodentransporte");
  if (ws.length === 1) redirect(ws[0].href);
  const docs = process.env.PATIENTENDOKU_URL;
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-1 text-2xl font-bold">Arbeitsbereich wählen</h1>
      <p className="mb-6 text-slate-500">Sie können jederzeit über das Menü wechseln, ohne sich erneut anzumelden.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {ws.map((w) => (
          <Link key={w.id} href={w.href} className="rounded-xl border-2 border-slate-200 bg-white p-5 hover:border-red-700 dark:border-slate-700 dark:bg-slate-800">
            <div className="text-lg font-bold">{w.label}</div>
            <div className="text-sm text-slate-600 dark:text-slate-300">{w.description}</div>
          </Link>
        ))}
        {docs && (
          <a href={docs} className="rounded-xl border-2 border-dashed border-slate-300 bg-white p-5 dark:border-slate-600 dark:bg-slate-800">
            <div className="text-lg font-bold">Patientendokumentation ↗</div>
            <div className="text-sm text-slate-600 dark:text-slate-300">Eigenständiges System mit eigener Anmeldung (Ärzte, Medical Escorts, Clinical Management)</div>
          </a>
        )}
      </div>
    </div>
  );
}
