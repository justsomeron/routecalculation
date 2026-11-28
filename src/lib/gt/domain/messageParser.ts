/**
 * Fehlertoleranter Parser für Textmeldungen aus alternativen Kanälen
 * (E-Mail, SMS, perspektivisch WhatsApp). Erzeugt nur ENTWÜRFE von
 * Ereignissen – die Zuordnung zu einem Transport und die Berechtigung des
 * Absenders prüft der Server gesondert (Kenntnis von Fall-ID oder
 * Telefonnummer allein genügt nie). Mehrdeutiges geht in die MOC-Prüfung.
 */
import { type ClosingCategory, type InterruptionReason, isStatusCode, type StatusCode } from "./catalog";
import { resolveClockTime } from "./time";

export interface ParsedDraft {
  type: "STATUS" | "ETA" | "MESSAGE" | "INTERRUPTION_START" | "INTERRUPTION_END" | "CLOSING_REPORT" | "TOTAL_KM" | "NEXT_DESTINATION";
  payload: Record<string, unknown>;
}

export interface ParsedMessage {
  caseId: string | null;
  transportRef: string | null;
  accessCode: string | null;
  registration: { organization?: string; callSign?: string; phone?: string } | null;
  occurredAt: string | null;
  drafts: ParsedDraft[];
  errors: string[];
  warnings: string[];
}

const CASE_RE = /\b([A-Z]{2,6}-\d{4}-\d{3,7})\b/i;
const REF_RE = /\b(BT-\d{4}-\d{4,7})\b/i;
const TIME_RE = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/;

function norm(s: string) {
  return s.normalize("NFKC").replace(/ /g, " ").trim();
}

function closingCategory(v: string): ClosingCategory {
  const t = v.toLowerCase();
  if (/ohne( weitere)? besonderheit/.test(t)) return "NONE";
  if (t.includes("organisator")) return "ORGANIZATIONAL";
  if (t.includes("medizin")) return "MEDICAL";
  if (t.includes("techni")) return "TECHNICAL";
  return "OTHER";
}

function interruptionReason(t: string): InterruptionReason {
  const l = t.toLowerCase();
  if (l.includes("hotel") || l.includes("übernacht") || l.includes("uebernacht")) return "HOTEL_OVERNIGHT";
  if (l.includes("ruhezeit") || l.includes("pause")) return "REST";
  if (l.includes("techn")) return "TECHNICAL";
  if (l.includes("wart")) return "WAITING";
  return "OTHER";
}

export function parseTextMessage(raw: string, nowMs: number, tz: string): ParsedMessage {
  const out: ParsedMessage = { caseId: null, transportRef: null, accessCode: null, registration: null, occurredAt: null, drafts: [], errors: [], warnings: [] };
  const text = norm(raw ?? "");
  if (!text) {
    out.errors.push("Leere Nachricht");
    return out;
  }
  if (text.length > 2000) {
    out.errors.push("Nachricht zu lang (max. 2000 Zeichen)");
    return out;
  }
  if (/\bnotfall\b/i.test(text)) {
    out.errors.push("Notfälle bitte sofort telefonisch an das MOC und – falls möglich – über den Notfall-Button der App melden. Diese Nachricht wurde NICHT als Notfall verarbeitet.");
    return out;
  }
  const ref = REF_RE.exec(text);
  if (ref) out.transportRef = ref[1].toUpperCase();
  const cm = CASE_RE.exec(text.replace(REF_RE, ""));
  if (cm) out.caseId = cm[1].toUpperCase();

  const lines = text.split(/\r?\n|;/).map(norm).filter(Boolean);
  let status: StatusCode | null = null;
  let interruptionText: string | null = null;
  let resumeAt: number | null = null;
  let resume = false;
  const reg: NonNullable<ParsedMessage["registration"]> = {};

  for (const line of lines) {
    const kv = /^([A-Za-zÄÖÜäöüß \-]+?)\s*[:=]\s*(.+)$/.exec(line);
    const key = kv ? kv[1].toLowerCase().trim() : "";
    const val = kv ? kv[2].trim() : line;

    if (/^code$|^zugangscode$/.test(key)) { out.accessCode = val.replace(/\s/g, "").toUpperCase(); continue; }
    if (/^(fall|fall-id|fallnummer)$/.test(key)) { out.caseId = val.toUpperCase().replace(/\s+/g, ""); continue; }
    if (/^(verband|organisation|kv|ov)$/.test(key)) { reg.organization = val; continue; }
    if (/^(fahrzeug|funkrufname|rufname)$/.test(key)) { reg.callSign = val; continue; }
    if (/^(telefon|tel|handy|mobil)$/.test(key)) { reg.phone = val; continue; }

    const st = /^status\s*[:=]?\s*(\d)\b/i.exec(line);
    if (st) {
      const n = Number(st[1]);
      if (isStatusCode(n)) status = n;
      else out.errors.push(`Unbekannter Status „${st[1]}“ (gültig: 3, 4, 7, 8, 1, 2)`);
      continue;
    }
    if (/^(eta|ankunft)$/.test(key)) {
      const t = TIME_RE.exec(val);
      if (!t) { out.errors.push("ETA nicht lesbar – bitte im Format HH:MM"); continue; }
      const tomorrow = /morgen/i.test(val);
      const ms = resolveClockTime(Number(t[1]), Number(t[2]), nowMs, tz, "future", tomorrow ? 1 : undefined);
      out.drafts.push({ type: "ETA", payload: { etaAt: new Date(ms).toISOString(), target: { label: "laut Meldung" } } });
      continue;
    }
    if (/^(ereigniszeit|zeit|uhrzeit)$/.test(key)) {
      const t = TIME_RE.exec(val);
      if (!t) { out.errors.push("Ereigniszeit nicht lesbar – bitte im Format HH:MM"); continue; }
      const yesterday = /gestern/i.test(val);
      out.occurredAt = new Date(resolveClockTime(Number(t[1]), Number(t[2]), nowMs, tz, "past", yesterday ? -1 : undefined)).toISOString();
      continue;
    }
    if (/^(weiterfahrt|fortsetzung)$/.test(key)) {
      const t = TIME_RE.exec(val);
      if (t) resumeAt = resolveClockTime(Number(t[1]), Number(t[2]), nowMs, tz, "future", /morgen/i.test(val) ? 1 : undefined);
      continue;
    }
    if (/^(ziel|nächstes ziel|naechstes ziel)$/.test(key)) {
      out.drafts.push({ type: "NEXT_DESTINATION", payload: { target: { label: val.slice(0, 200) } } });
      continue;
    }
    if (/^(mitteilung|nachricht|info|bemerkung)$/.test(key)) {
      out.drafts.push({ type: "MESSAGE", payload: { text: val.slice(0, 1000) } });
      continue;
    }
    if (/^(abschlussmeldung|abschluss)$/.test(key)) {
      const category = closingCategory(val);
      out.drafts.push({ type: "CLOSING_REPORT", payload: category === "NONE" ? { category } : { category, text: val.slice(0, 1000) } });
      continue;
    }
    if (/^(gesamtkilometer|kilometer|km)$/.test(key)) {
      const n = /^(\d{1,5})/.exec(val.replace(/\./g, ""));
      if (!n) { out.errors.push("Gesamtkilometer nicht lesbar – bitte nur die Zahl angeben"); continue; }
      out.drafts.push({ type: "TOTAL_KM", payload: { km: Number(n[1]) } });
      continue;
    }
    if (/fahrt fortsetzen|weiterfahrt|fahrt wird fortgesetzt/i.test(line)) { resume = true; continue; }
    if (/hotel erreicht|übernachtung|uebernachtung|fahrt unterbrechen|unterbrechung|ruhezeit/i.test(line)) {
      interruptionText = (interruptionText ? interruptionText + " " : "") + line;
      continue;
    }
    if (CASE_RE.test(line) || REF_RE.test(line)) continue;
    if (kv) out.warnings.push(`Unbekannte Angabe „${kv[1]}“ wurde ignoriert`);
    else out.warnings.push(`Zeile nicht zugeordnet: „${line.slice(0, 60)}“`);
  }

  if (Object.keys(reg).length) out.registration = reg;
  if (status !== null) out.drafts.unshift({ type: "STATUS", payload: { status } });
  if (interruptionText) {
    out.drafts.push({
      type: "INTERRUPTION_START",
      payload: { reason: interruptionReason(interruptionText), ...(resumeAt ? { expectedResumeAt: new Date(resumeAt).toISOString() } : {}) },
    });
  } else if (resume) {
    out.drafts.push({ type: "INTERRUPTION_END", payload: {} });
  }
  if (!out.caseId && !out.transportRef) out.errors.push("Fall-ID bzw. Transportreferenz fehlt");
  if (out.drafts.length === 0 && !out.registration) out.errors.push("Keine verarbeitbare Angabe gefunden");
  return out;
}
