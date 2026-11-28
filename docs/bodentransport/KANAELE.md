# Alternative Kommunikationskanäle (E-Mail, SMS, WhatsApp)

**Status:** Parser implementiert und getestet (`src/lib/gt/domain/messageParser.ts`, `tests/gt/parser-time-location.test.ts`). **Keine produktive Kanalanbindung.** Der Admin-Schalter ist gesperrt, bis die Voraussetzungen erfüllt sind.

## 1. Gemeinsame Regeln (für alle Kanäle verbindlich)

1. **Kenntnis von Fall-ID oder Telefonnummer berechtigt nie.** Telefonnummern und E-Mail-Absender sind fälschbar (SMS-Spoofing, E-Mail ohne DMARC).
2. Zuordnung nur über einen **Kanal-Zugangscode je Transport** (`Code: XXXX-XXXX`), den die Besatzung in der App bzw. im Auftrags-Link sieht, plus eine eindeutige Transportreferenz (`BT-…`), wenn eine Fall-ID mehrere Aufträge hat.
3. Gleiche Validierung wie in der App (`validateEvent`). Ereignis-IDs werden aus Kanal-Nachrichten-ID und Absender abgeleitet, damit doppelte Zustellungen idempotent sind.
4. Unvollständige, mehrdeutige oder nicht zuordenbare Nachrichten lösen **keine Statusänderung** aus. Sie gehen in eine MOC-Prüfliste, und der Absender bekommt eine verständliche Rückfrage.
5. **Notfälle werden per Text nicht verarbeitet.** Der Absender erhält den Hinweis, sofort anzurufen (im Parser umgesetzt).
6. Rückmeldungen an den Absender enthalten keine Gesundheitsangaben, nur „Status 4 für BT-… verbucht“.
7. Jede Nachricht wird mit Kanal, Eingangszeit und Ergebnis protokolliert. Die Rohnachricht wird nach Verarbeitung nur so lange gespeichert wie nötig.

## 2. Bewertung je Kanal

| Kanal | Technik | Datenschutz | Kosten | Empfehlung |
|---|---|---|---|---|
| **E-Mail** | Eingang über ein eigenes Postfach (IMAP-Abruf) oder einen Inbound-Webhook des Mailservers; Absender-Authentifizierung (DKIM/DMARC) prüfbar | Transportverschlüsselung TLS, aber keine Ende-zu-Ende-Verschlüsselung; Mailserver im eigenen Betrieb (vorhandener SMTP) → kein neuer Auftragsverarbeiter | ~0 € (vorhandene Infrastruktur) | **Als erster Kanal** umsetzen (nächstes Inkrement), mit Zugangscode-Pflicht |
| **SMS** | SMS-Gateway mit Webhook (Anbieter mit Sitz/Verarbeitung in der EU, z. B. deutsche Anbieter) | Inhalte für Gateway und Mobilfunknetz lesbar; Absendernummern fälschbar → nur mit Zugangscode; Auftragsverarbeitungsvertrag nötig | eigene Rufnummer + ca. 5–10 ct je SMS (eingehend/Antwort) | Möglich als Rückfallweg bei schlechter Datenverbindung; nur mit AVV und ohne medizinische Inhalte |
| **WhatsApp** | Nur über die WhatsApp Business Platform (Cloud API, Meta) – private WhatsApp-Konten sind ausgeschlossen | Meta als Auftragsverarbeiter mit Drittlandbezug (USA, Data Privacy Framework); Metadaten bei Meta; Gesundheitsbezug kritisch; viele Datenschutzaufsichten sehen WhatsApp im Gesundheitskontext kritisch | Gebühren je Konversation, Business-Verifizierung | **Nicht empfohlen.** Alternative: Die Partner-App ist ohne Installation und ohne Registrierung per Link nutzbar und funktioniert offline mit späterer Übertragung |

## 3. Nachrichtenformat (fehlertolerant)

Groß-/Kleinschreibung egal, „Schlüssel: Wert“ je Zeile oder durch `;` getrennt. Unbekannte Zeilen werden gemeldet, aber nicht verarbeitet.

```
DRK-2026-12345
Code: 7KQ2-M9XA
Status 4
Ereigniszeit: 08:12
Mitteilung: Patient noch nicht transportbereit
```

Unterstützt: `Fall`, `Code`, Transportreferenz `BT-…`, `Status N`, `ETA: HH:MM [morgen]`, `Ereigniszeit: HH:MM [gestern]`, `Ziel:`, `Mitteilung:`, `Abschlussmeldung:` (Kategorie wird erkannt), `Gesamtkilometer:`, „Hotel erreicht / Übernachtung / Fahrt unterbrechen“, `Weiterfahrt: Morgen 07:30`, „Fahrt fortsetzen“. Uhrzeiten werden in der Zone des Auftrags aufgelöst (ETA → nächstes Vorkommen, Ereigniszeit → letztes Vorkommen).

## 4. Voraussetzungen für die produktive Freigabe

- [ ] Kanal-Zugangscode je Transport (Datenmodell + Anzeige in der App) – technisch, nächstes Inkrement
- [ ] Eingangsendpunkt mit Signaturprüfung (Webhook-HMAC) bzw. IMAP-Abruf und Prüfliste im MOC
- [ ] AVV mit SMS-Anbieter; DSFA-Ergänzung
- [ ] Zugangsdaten (Postfach, Gateway) als Secrets – **nicht vorhanden**
