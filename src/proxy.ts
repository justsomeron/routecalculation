import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";

const SESSION_COOKIE = "session";

const PUBLIC_PATHS = [
  "/login",
  "/forgot-password",
  "/set-password",
  "/api/auth/login",
  "/api/auth/forgot-password",
  "/api/auth/set-password",
  // Transportpartner ohne Registrierung: eigene Token-Prüfung je Route
  "/t",
  "/api/gt/crew",
  "/gt-sw.js",
  "/manifest-partner.webmanifest",
];

function isPublic(pathname: string) {
  return (
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/")) ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  );
}

async function verify(token: string) {
  try {
    const secret = new TextEncoder().encode(process.env.SESSION_SECRET);
    const { payload } = await jwtVerify(token, secret);
    return payload as { sub: string; role: string };
  } catch {
    return null;
  }
}

/**
 * CSRF-Schutz für cookie-basierte API-Aufrufe: zustandsändernde Requests
 * müssen vom eigenen Ursprung kommen (Origin-Header). Crew-Endpunkte nutzen
 * Bearer-Token statt Cookies und sind davon nicht betroffen.
 */
function crossOrigin(req: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return false;
  const origin = req.headers.get("origin");
  if (!origin) return false; // Nicht-Browser-Clients senden kein Cookie-basiertes CSRF
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/gt/crew") && crossOrigin(req)) {
    return NextResponse.json({ error: "Ungültiger Ursprung" }, { status: 403 });
  }

  if (isPublic(pathname)) {
    return NextResponse.next();
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await verify(token) : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  const isAdminPath =
    pathname.startsWith("/admin") || pathname.startsWith("/api/admin");
  const isReportsPath =
    pathname.startsWith("/reports") || pathname.startsWith("/api/reports");

  const forbidden =
    (isAdminPath && session.role !== "ADMIN") ||
    (isReportsPath &&
      session.role !== "ADMIN" &&
      session.role !== "BUSINESS_DEVELOPMENT");

  if (forbidden) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Keine Berechtigung" },
        { status: 403 },
      );
    }
    return NextResponse.redirect(new URL("/", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
