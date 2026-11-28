import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "DRK Bodentransport – Transportpartner",
  description: "Statusmeldungen für beauftragte Bodentransporte",
  robots: { index: false, follow: false },
  manifest: "/manifest-partner.webmanifest",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#b91c1c" };

/** Transportpartner-Bereich: ohne Konto, Zugang über Link des MOC/der Organisation. */
export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex items-center gap-2 bg-red-700 px-4 py-1.5 text-sm font-semibold text-white">
        <span className="grid h-6 w-6 place-items-center rounded bg-white text-xs font-black text-red-700" aria-hidden>+</span>
        DRK Bodentransport · Transportpartner
      </div>
      {children}
    </div>
  );
}
