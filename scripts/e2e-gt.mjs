/**
 * Browser-E2E Bodentransport (Playwright, Chromium). Nur synthetische Daten.
 * Voraussetzung: laufender Server (BASE_URL), Admin mit Modulberechtigung
 * GROUND_TRANSPORT_MOC (E2E_EMAIL/E2E_PASSWORD) und eine aktive Organisation.
 *
 *   BASE_URL=http://127.0.0.1:3100 E2E_EMAIL=… E2E_PASSWORD=… node scripts/e2e-gt.mjs
 */
import { createRequire } from "node:module";
// Playwright ist in der Testumgebung global installiert (kein Projekt-Dependency)
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";

const BASE = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const OUT = process.env.E2E_OUT ?? "test-evidence/gt";
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log("✓", name);
  } catch (e) {
    results.push({ name, ok: false, error: String(e).slice(0, 300) });
    console.log("✗", name, String(e).slice(0, 300));
    throw e;
  }
};

const browser = await chromium.launch();
const moc = await browser.newContext({ viewport: { width: 1600, height: 1000 }, baseURL: BASE });
const crewCtx = await browser.newContext({ ...devices["iPhone 13"], baseURL: BASE, geolocation: { latitude: 50.0379, longitude: 8.5622, accuracy: 12 }, permissions: ["geolocation"], locale: "de-DE", timezoneId: "Europe/Berlin" });
const m = await moc.newPage();
const c = await crewCtx.newPage();
const jsErrors = [];
for (const p of [m, c]) p.on("pageerror", (e) => jsErrors.push(e.message));
const caseId = `DRK-2026-${String(Date.now()).slice(-5)}`;
let transportUrl = "";

try {
  await step("Login mit Arbeitsbereich „Medical Operations Center“", async () => {
    await m.goto("/login");
    await m.getByRole("button", { name: /Medical Operations Center/ }).click();
    await m.locator('input[type="email"]').fill(process.env.E2E_EMAIL);
    await m.locator('input[type="password"]').fill(process.env.E2E_PASSWORD);
    await m.getByRole("button", { name: "Anmelden" }).click();
    await m.waitForURL("**/bodentransporte");
    await m.getByText("Bodentransporte Live").first().waitFor();
    await m.getByTitle(/Abgleich vor/).waitFor({ timeout: 15000 });
  });

  let orgLink = "";
  await step("Organisations-Link erzeugen (Zugänge)", async () => {
    await m.goto("/bodentransporte/zugaenge");
    const row = m.locator("li").filter({ has: m.locator("b", { hasText: /^DRK KV Musterstadt \(Test\)$/ }) });
    await row.getByRole("button", { name: "Organisations-Link erzeugen" }).click();
    orgLink = await row.locator('input[readonly]').inputValue();
    if (!orgLink.includes("/t/anmelden#")) throw new Error("Link fehlt");
  });

  await m.goto("/bodentransporte");
  await m.getByTitle(/Abgleich vor/).waitFor({ timeout: 15000 });

  await step("Partner meldet Transport ohne Registrierung an (Smartphone)", async () => {
    await c.goto(orgLink);
    await c.getByText("Organisation: ").waitFor();
    await c.getByLabel("Fall-ID (Pflicht)").fill(caseId);
    await c.getByLabel("Fahrzeugkennung / Funkrufname (Pflicht)").fill("RTW 01");
    await c.getByLabel("Telefonische Erreichbarkeit (Pflicht)").fill("+49 170 1234567");
    await c.screenshot({ path: `${OUT}/01-partner-anmeldung.png`, fullPage: true });
    await c.getByRole("button", { name: "Transport anmelden" }).click();
    await c.waitForURL(/\/t\/[0-9a-f-]{36}$/);
    transportUrl = c.url();
    await c.getByText("✓ Alles übermittelt").waitFor({ timeout: 15000 });
    await c.getByText("Anfahrt", { exact: false }).first().waitFor();
  });

  await step("MOC sieht neuen Transport ohne Neuladen (SSE)", async () => {
    await m.getByText(caseId).first().waitFor({ timeout: 15000 });
    await m.getByText("Selbstanmeldung – prüfen").first().waitFor();
  });

  await step("Status 4 mit verspäteter Ereigniszeit und Mitteilung → Popup im MOC", async () => {
    await c.getByRole("button", { name: /Nächster regulärer Status.*Am Abholort/s }).click();
    await c.getByRole("button", { name: "Zeit anpassen" }).click();
    await c.getByRole("button", { name: "Minute verringern" }).click();
    await c.getByRole("button", { name: "Minute verringern" }).click();
    await c.getByLabel("Mitteilung (optional)").fill("Patient noch nicht transportbereit");
    await c.screenshot({ path: `${OUT}/02-partner-status4.png` });
    await c.getByRole("button", { name: "Status 4 senden" }).click();
    await c.getByText("✓ Alles übermittelt").waitFor({ timeout: 15000 });
    const popup = m.locator('[role="status"]', { hasText: "Patient noch nicht transportbereit" });
    await popup.waitFor({ timeout: 15000 });
    await m.screenshot({ path: `${OUT}/03-moc-popup.png` });
    await popup.getByRole("button", { name: "Zur Kenntnis genommen" }).click();
    await popup.waitFor({ state: "detached", timeout: 10000 });
  });

  await step("ETA über Pfeiltasten aktualisieren (ohne Statuswechsel)", async () => {
    await c.getByRole("button", { name: /ETA angeben/ }).click();
    await c.getByLabel("Ziel der ETA").fill("Krankenhaus Musterstadt");
    await c.getByRole("button", { name: "Stunde erhöhen" }).click();
    await c.getByRole("button", { name: "ETA senden" }).click();
    await c.getByText("✓ Alles übermittelt").waitFor({ timeout: 15000 });
    await m.locator("article", { hasText: caseId }).getByText("noch ca.").waitFor({ timeout: 15000 });
  });

  await step("Einmalige Standortanfrage: Zustimmung → Position im MOC mit Genauigkeit", async () => {
    const card = m.locator("article", { hasText: caseId });
    await card.getByRole("link", { name: caseId }).click();
    await m.waitForURL(/\/bodentransporte\/[0-9a-f-]{36}$/);
    await m.getByRole("button", { name: "📍 Einmaligen Standort anfragen" }).click();
    await m.locator("textarea").fill("Medical Crew findet den Treffpunkt nicht");
    await m.getByRole("button", { name: "Absenden" }).click();
    await m.getByText("Standortanfrage versendet").first().waitFor({ timeout: 10000 });
    await c.getByText("Standortanfrage des MOC").waitFor({ timeout: 20000 });
    await c.screenshot({ path: `${OUT}/04-partner-standortanfrage.png` });
    await c.getByRole("button", { name: "Einmalig Standort teilen" }).click();
    await c.getByText("Einmaliger Standort ist für das MOC sichtbar").waitFor({ timeout: 20000 });
    await m.getByText(/sichtbar bis .* \(±12 m\)/).waitFor({ timeout: 15000 });
    await m.locator(".leaflet-container").waitFor();
    await m.screenshot({ path: `${OUT}/05-moc-detail-einmalstandort.png`, fullPage: true });
  });

  await step("Offline-Meldung: lokal ausstehend, nach Wiederverbindung bestätigt", async () => {
    await crewCtx.setOffline(true);
    await c.getByRole("button", { name: "✉ Mitteilung" }).click();
    await c.locator("textarea").fill("Flugzeug verspätet");
    await c.getByRole("button", { name: "Senden" }).click();
    await c.getByText("noch nicht übermittelt").first().waitFor({ timeout: 10000 });
    await c.screenshot({ path: `${OUT}/06-partner-offline.png` });
    await crewCtx.setOffline(false);
    await c.getByText("✓ Alles übermittelt").waitFor({ timeout: 20000 });
  });

  await step("Notfall mit unbekanntem Zielkrankenhaus → Alarm bis Kenntnisnahme", async () => {
    await m.goto("/bodentransporte");
    await m.getByTitle(/Abgleich vor/).waitFor({ timeout: 15000 });
    await c.getByRole("button", { name: /Status melden|Patiententransport/ }).first().isVisible().catch(() => {});
    await c.getByRole("button", { name: "⚠ Notfall melden" }).click();
    await c.getByLabel("Kurze Beschreibung / Grund (Pflicht)").fill("Zustandsverschlechterung");
    await c.getByLabel("Zielkrankenhaus steht noch nicht fest (später ergänzen)").check();
    await c.screenshot({ path: `${OUT}/07-partner-notfall.png` });
    await c.getByRole("button", { name: "Notfall an MOC senden" }).click();
    const alarm = m.getByRole("alertdialog", { name: "Notfallmeldung" });
    await alarm.waitFor({ timeout: 15000 });
    await alarm.getByText("noch offen").first().waitFor();
    await m.screenshot({ path: `${OUT}/08-moc-notfallalarm.png` });
    await m.waitForTimeout(2000);
    if (!(await alarm.isVisible())) throw new Error("Alarm verschwand ohne Kenntnisnahme");
    await alarm.getByRole("button", { name: "Kenntnis genommen" }).click();
    await alarm.waitFor({ state: "detached", timeout: 10000 });
    await m.locator("article", { hasText: caseId }).getByText("NOTFALL / ZIELÄNDERUNG").waitFor();
  });

  await step("Status 7 → 8 (Abschlussmeldung Pflicht) → 1 → 2 (km) → Historie", async () => {
    for (const [st, extra] of [[7], [8, "closing"], [1], [2, "km"]]) {
      await c.getByRole("button", { name: new RegExp(`^${st}`) }).first().click().catch(async () => {
        await c.getByRole("button", { name: new RegExp(`Nächster regulärer Status`) }).click();
      });
      if (extra === "closing") await c.getByText("Ohne weitere Besonderheiten").click();
      if (extra === "km") await c.getByLabel(/Gesamtkilometer des gesamten Auftrags/).fill("212");
      await c.getByRole("button", { name: `Status ${st} senden` }).click();
      await c.getByText("✓ Alles übermittelt").waitFor({ timeout: 15000 });
    }
    // Notfall bleibt bis zur Erledigung hervorgehoben – MOC markiert als erledigt
    await m.goto(transportUrl.replace(/\/t\//, "/bodentransporte/"));
    await m.getByRole("button", { name: "Ergänzen / erledigen" }).click();
    m.once("dialog", (d) => d.accept());
    await m.getByRole("button", { name: "Als erledigt markieren" }).click();
    await m.getByText("Vollständig abgeschlossen").waitFor({ timeout: 15000 });
    await m.goto("/bodentransporte/historie");
    await m.getByRole("link", { name: caseId }).waitFor({ timeout: 15000 });
    await m.screenshot({ path: `${OUT}/09-moc-historie.png` });
    await c.getByText("vollständig abgeschlossen").waitFor({ timeout: 20000 });
    await c.screenshot({ path: `${OUT}/10-partner-abgeschlossen.png`, fullPage: true });
  });

  await step("Keine Koordinaten im Export; Standort nach Abschluss gelöscht", async () => {
    const id = transportUrl.split("/").pop();
    // Im Browserkontext abrufen (Secure-Session-Cookie)
    const res = await m.evaluate(async (tid) => {
      const e = await fetch(`/api/gt/transports/${tid}/export?format=json`);
      const dd = await fetch(`/api/gt/transports/${tid}`);
      return { es: e.status, body: await e.text(), ds: dd.status, d: await dd.json() };
    }, id);
    if (res.es !== 200 || res.ds !== 200) throw new Error(`HTTP ${res.es}/${res.ds}`);
    const body = res.body;
    const d = res.d;
    if (!body.includes(caseId)) throw new Error("Export unvollständig");
    if (body.includes("50.0379") || body.includes("8.5622")) throw new Error("Koordinaten im Export");
    if (d.summary.locations.length) throw new Error("Standort nach Abschluss noch vorhanden");
  });

  await step("Fremder Crew-Zugang / ohne Token abgewiesen", async () => {
    const id = transportUrl.split("/").pop();
    const r = await c.request.get(`/api/gt/crew/transports/${id}`, { headers: { authorization: "Bearer " + "A".repeat(43) } });
    if (r.status() !== 401) throw new Error("erwartet 401, erhalten " + r.status());
    const r2 = await c.request.get(`/api/gt/transports`);
    if (r2.status() !== 401) throw new Error("MOC-API ohne Login erreichbar: " + r2.status());
  });

  if (jsErrors.length) throw new Error("JS-Fehler: " + jsErrors.join(" | "));
} finally {
  fs.writeFileSync(`${OUT}/e2e-result.json`, JSON.stringify({ at: new Date().toISOString(), results, jsErrors }, null, 2));
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} Schritte bestanden`);
  process.exitCode = failed || jsErrors.length ? 1 : 0;
}
