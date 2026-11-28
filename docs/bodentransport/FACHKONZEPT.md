# Fachkonzept Bodentransport

Implementierung: `src/lib/gt/domain/` (rein, ohne I/O, identisch auf Gerät und Server). Tests: `tests/gt/*.test.ts`.

## 1. Begriffe

| Begriff | Bedeutung |
|---|---|
| Fall-ID | Übergeordnete Referenz (z. B. `DRK-2026-12345`). Mehrere Transportaufträge je Fall-ID sind möglich. Es wird **keine Patientenakte** angelegt. |
| Transportauftrag | Eindeutig über die UUID und die Referenz `BT-JJJJ-NNNNNN`. Ein Auftrag kann Teilstrecken, Wegpunkte, Unterbrechungen und mehrere Tage umfassen. |
| Ereignis | Unveränderlicher Eintrag (Status, Mitteilung, ETA, Wegpunkt, Unterbrechung, Notfall, Abschluss, Korrektur …) mit Ereignis-, Übermittlungs- und Empfangszeit |
| Projektion | Der aus allen Ereignissen abgeleitete aktuelle Zustand |

## 2. Rettungsdienststatus

Reguläre Abfolge: **3 → 4 → 7 → 8 → 1 → 2** (`REGULAR_SEQUENCE`). Sie wird **nie numerisch** ausgewertet.
- Der nächste reguläre Status wird hervorgehoben. Alle anderen bleiben wählbar.
- Ein übersprungener oder abweichender Status wird angenommen und als Abweichung markiert.
- Eine erneute Meldung desselben Status ist kein neuer Auftrag. Der Statusbeginn bleibt erhalten.
- Reine Crew-Transfers laufen regulär nur 3 → 2. Es werden keine fiktiven Patientenereignisse erzeugt.

**Verspätete Meldungen:** Ereignisse werden nach tatsächlicher Ereigniszeit sortiert. Aktueller Status ist der mit der jüngsten Ereigniszeit. Eine nachgereichte frühere Meldung wird chronologisch eingeordnet und setzt den Status nicht zurück. Ist sie mehr als 5 Minuten nach dem Ereignis eingegangen, wird sie als „verspätet gemeldet“ mit Eingangszeit gekennzeichnet.

## 3. Operative Phase (ergänzend, ändert nie den Status)

Katalog `PHASES` (Anfahrt Abholort/Flughafen, Crew abholen, Crew-Transfer, Anfahrt Hotel, Warten auf Patient, Übergabe, Rückfahrt …) mit Vorschlägen je Status.
- Eine Phase gilt **nur in der Statusperiode, in der sie gemeldet wurde**. Nach einem Statuswechsel steht „nicht angegeben“ da, statt eine veraltete Angabe als Tatsache zu zeigen.
- Eine aktive Unterbrechung hat in der Anzeige Vorrang.

Beispiele: 3 + Anfahrt Hotel · 3 + Übernachtung · 7 + Notfall/Zieländerung · 1 + Crew-Transfer zum Hotel.

## 4. Wegpunkte und Teilstrecken

Optional – für Direkttransporte nicht nötig. Orte: Wache, Flughafen, Flugzeug, Krankenhaus, Hotel, Heimatanschrift, Sonstiges. Zwecke: Crew abholen/absetzen, Patient abholen/übergeben, Übernachtung, Zwischenstopp, Wartepunkt, Unterbrechung, Beginn/Ende. Geplante und tatsächliche Zeiten sind optional. MOC und Besatzung können Wegpunkte jederzeit ergänzen, ändern oder entfernen.

## 5. Unterbrechungen und Übernachtungen

- Schnellaktionen „Fahrt unterbrechen“ und „Fahrt fortsetzen“. Gründe: Hotelübernachtung, Ruhezeit, Wartezeit, organisatorisch, technisch, sonstig. Optional Ort, erwartete Weiterfahrt und Mitteilung.
- Der Status bleibt erhalten. Ein unterbrochener Auftrag bleibt aktiv und erscheint im MOC gruppiert (standardmäßig eingeklappt).
- Eine ETA wird bei Unterbrechung als „überholt“ markiert.
- **Hotelübernachtung/Ruhezeit beendet jede Standortverarbeitung serverseitig.** Nach der Fortsetzung ist eine neue ausdrückliche Freigabe nötig.
- Warnung „lange Anfahrt“ rechnet geplante Unterbrechungen heraus. Eine überschrittene geplante Weiterfahrt erzeugt nur einen organisatorischen Hinweis. Es gibt keine Aufforderung zur vorzeitigen Weiterfahrt: Ruhezeiten haben Vorrang, und das steht auch so in der App.

## 6. ETA

- Optional bei Status 3 und 7 und jederzeit unabhängig vom Status. Eine ETA bezieht sich immer auf ein Ziel (Wegpunkt oder Bezeichnung).
- **Uhrzeitwahl:** Stunde und Minute haben je eigene Pfeiltasten (▲▼) und erlauben direkte Eingabe. Ein Folgetag wird automatisch erkannt, mit Tag ±1 korrigierbar. Wahlweise lässt sich die Restfahrzeit in Minuten eingeben. Feste ±-Schnelltasten gibt es nicht.
- ETA-Zustände: aktuell · erreicht (Ankunftsstatus 4/8 oder Wegpunkt erreicht) · ersetzt · überholt (Unterbrechung / Zieländerung / Statuswechsel). Die Historie bleibt mit der Abweichung zur vorherigen ETA erhalten.
- Eine überschrittene ETA ist nur ein Hinweis, kein Zwischenfall.

## 7. Notfall / außerplanmäßige Zieländerung

- Kleiner, eindeutiger Button, jederzeit erreichbar. Kompakter Dialog: Beschreibung (Pflicht), abweichendes Zielkrankenhaus **oder** „steht noch nicht fest“, Ereigniszeit, optional ETA.
- Eigenes, priorisiertes Ereignis, **kein Status**. Der Status bleibt. Das Originalziel bleibt erhalten, die alte ETA wird als „überholt“ markiert.
- MOC: Alarm mit eigenem Ton und Banner bis zur **ausdrücklichen Kenntnisnahme**. Kenntnisnahme heißt nicht erledigt. Erledigt ist ein eigener, dokumentierter Schritt.
- Auch wenn das MOC den Notfall stellvertretend erfasst, wird alarmiert. Ergänzungen durch das MOC selbst alarmieren nicht.
- Nicht bestätigte Übermittlung → großer Hinweis „NICHT beim MOC eingegangen – sofort anrufen“ mit Telefonnummer.
- Ersetzt weder Telefon noch etablierte Notfallverfahren. Es gibt keine medizinischen Entscheidungen durch die Software.
- Über Textkanäle (SMS/E-Mail) werden Notfälle bewusst **nicht** verarbeitet; der Absender bekommt den Hinweis, anzurufen.

## 8. Abschlussregeln

| Konstellation | „Fahrt beendet“ | Vollständig abgeschlossen (→ Historie) |
|---|---|---|
| Patiententransport | Status 2 | Status 2 + Abschlussmeldung + Gesamtkilometer |
| Reiner Crew-Transfer | Status 2 | Status 2 + Gesamtkilometer |
| Abbruch | Abbruch mit Grund | + Gesamtkilometer (0 nach Bestätigung zulässig); Abschlussmeldung nur, wenn bereits ein Patient befördert wurde (4/7/8/1 dokumentiert) |
| Stornierung (nur MOC) | – | sofort |

- **Status 8:** Die Abschlussmeldung ist Pflicht. „Ohne Besonderheiten“ genügt. Sonst Kategorie und kurze Beschreibung. Gab es schon Meldungen, wird „Ohne **weitere** Besonderheiten“ angeboten. Frühere Meldungen bleiben vollständig sichtbar.
- **Status 1** schließt nichts ab (nachgelagerter Crew-Transfer, Hotel, Rückfahrt).
- **Status 2 ohne km:** Der Auftrag gilt als „Fahrt beendet – Abschluss unvollständig“ und bleibt in eigener Gruppe sichtbar.
- **km-Plausibilität:** nur ganze Zahlen 0…10 000. Bei 0 oder mehr als `kmConfirmAbove` (Standard 1500) ist eine ausdrückliche Bestätigung nötig. Es gibt keine Schätzungen.
- Der Abschluss eines Auftrags schließt nie den medizinischen Fall.

## 9. Korrekturen

Korrekturen sind eigene Ereignisse (`CORRECTION`) mit alter und neuer Angabe, Person, Zeitpunkt und optionaler Begründung.
- Korrigierbar sind Ereigniszeit und je Typ definierte Felder (Status, Text, km, ETA …). Ein Eintrag kann zurückgezogen werden, das gilt nicht für Notfälle.
- Besatzungen korrigieren nur eigene Einträge, auch nach Abschluss noch 72 h (Mitteilungen, km, Abschlussmeldung, Korrekturen).
- Stammdaten (Fall-ID, Fahrzeug, Telefon) ändert man über `DETAILS_UPDATE`. Eine von der Besatzung geänderte Fall-ID setzt den Auftrag auf „unbestätigt“, bis das MOC die Zuordnung bestätigt.

## 10. Warnhinweise (konfigurierbar, nur Prüfhinweise)

Lange Anfahrt (ohne geplante Unterbrechungen), lange Wartezeit (4), lange Transportdauer (7), Übergabe ausstehend (8), Status 2 ausstehend (1, nicht während Unterbrechung), ETA überschritten, geplante Weiterfahrt überschritten, Abschlussmeldung/km fehlen, Selbstanmeldung unbestätigt.

## 11. Zeiten und Zeitzonen

- Gespeichert wird in UTC, zusätzlich die IANA-Zone des meldenden Geräts. Im MOC wird in Europe/Berlin angezeigt.
- Ereignis-, Übermittlungs- (`submittedAt`) und Empfangszeit (`receivedAt`, Server) sowie Korrekturzeit werden getrennt geführt.
- Sommerzeitlücken und doppelte Stunden werden erkannt (`time.ts`). Mitternacht und Folgetage werden für ETA und Ereigniszeit richtig aufgelöst.
- Ereigniszeiten mehr als 10 min in der Zukunft oder mehr als 30 Tage zurück werden abgelehnt.
