/**
 * Arbeitsbereiche der Plattform „DRK Medical Operations“.
 * Die Auswahl eines Arbeitsbereichs ist NIE selbst eine Berechtigung – jede
 * Seite/API prüft serverseitig Rolle bzw. Modulberechtigung.
 */
export type WorkspaceId = "ROUTE_PLANNING" | "GROUND_TRANSPORT" | "REPORTS" | "ADMINISTRATION";

export interface Workspace {
  id: WorkspaceId;
  label: string;
  description: string;
  href: string;
}

export const WORKSPACES: Record<WorkspaceId, Workspace> = {
  GROUND_TRANSPORT: { id: "GROUND_TRANSPORT", label: "Bodentransporte Live", description: "Medical Operations Center: laufende Bodentransporte, Meldungen, Karte, Historie", href: "/bodentransporte" },
  ROUTE_PLANNING: { id: "ROUTE_PLANNING", label: "Routenkalkulation", description: "Wirtschaftlichste Transporteure entlang einer Route finden", href: "/" },
  REPORTS: { id: "REPORTS", label: "Reports", description: "Auswertungen und PDF-Berichte", href: "/reports" },
  ADMINISTRATION: { id: "ADMINISTRATION", label: "Administration", description: "Benutzer, Organisationen, Einstellungen", href: "/admin/users" },
};

export function workspacesFor(user: { role: string; modulePermissions: string[] }): Workspace[] {
  const out: Workspace[] = [];
  if (user.modulePermissions.includes("GROUND_TRANSPORT_MOC")) out.push(WORKSPACES.GROUND_TRANSPORT);
  out.push(WORKSPACES.ROUTE_PLANNING);
  if (user.role === "ADMIN" || user.role === "BUSINESS_DEVELOPMENT") out.push(WORKSPACES.REPORTS);
  if (user.role === "ADMIN") out.push(WORKSPACES.ADMINISTRATION);
  return out;
}
