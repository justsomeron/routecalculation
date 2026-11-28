import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { AppNav } from "@/components/AppNav";
import { workspacesFor } from "@/lib/workspaces";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppNav name={user.name} role={user.role} workspaces={workspacesFor(user).map((w) => ({ id: w.id, label: w.label, href: w.href }))} patientDocsUrl={process.env.PATIENTENDOKU_URL ?? null} />
      <main className="mx-auto w-full max-w-[110rem] flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}
