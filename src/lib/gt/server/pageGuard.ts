import "server-only";
import { getCurrentUser } from "@/lib/auth";

/** Für Server-Seiten: aktueller Benutzer mit MOC-Berechtigung oder null. */
export async function mocPageUser() {
  const user = await getCurrentUser();
  if (!user || !user.modulePermissions.includes("GROUND_TRANSPORT_MOC")) return null;
  return user;
}

export function mapConfig() {
  return {
    tileUrl: process.env.GT_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: process.env.GT_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende',
  };
}
