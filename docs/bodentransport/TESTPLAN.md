# Test- und Abnahmeplan – DRK Bodentransport

Nur synthetische Testdaten. Legende: ✅ automatisiert getestet und bestanden · 🧪 manuell zu prüfen · ⬜ noch nicht getestet / Funktion offen

## 1. Ausführung

```bash
npm test                      # Unit + Integration (Integration braucht DATABASE_URL)
```

```bash
NODE_PATH=$(npm root -g) BASE_URL=http://127.0.0.1:3100 E2E_EMAIL=… E2E_PASSWORD=… node scripts/e2e-gt.mjs
```

Ergebnis Inkrement 1 (2026-11-28): **58/58** Unit-/Integrationstests (davon 12 gegen PostgreSQL 16), **12/12** Browser-E2E-Schritte (Chromium; MOC-Desktop + emuliertes iPhone 13 mit Geolocation), keine JavaScript-Fehler. Nachweise: `test-evidence/gt/`.

## 2. Fachliche Szenarien

| Bereich | Szenario | Test | Status |
|---|---|---|---|
| Plattform | Gemeinsamer Einstieg mit Arbeitsbereichswahl | E2E „Login mit Arbeitsbereich“ | ✅ |
| | MOC-API ohne Anmeldung → 401 | E2E | ✅ |
| | Modulberechtigung erforderlich, Entzug wirkt sofort | Code (`requireMoc`), manuell | 🧪 |
| | Patientendoku unverändert | kein Commit im Doku-Repo | ✅ |
| | Routenkalkulation unverändert funktionsfähig | Build ok; manueller Regressionstest | 🧪 |
| Transporte | Direkttransport 3→4→7→8→1→2 mit Abschluss | Unit + E2E | ✅ |
| | Mehrere Aufträge je Fall-ID | Integration, Demo | ✅ |
| | Vorgelagerter Crew-Transfer (Wegpunkt, ETA erreicht bei Ankunft) | Unit | ✅ |
| | Nachgelagerter Crew-Transfer nach Status 1 bleibt aktiv | Unit | ✅ |
| | Hotelübernachtung in Status 3, Fortsetzung am Folgetag | Unit | ✅ |
| | Reiner Crew-Transfer 3→2 + km | Unit | ✅ |
| | Abbruch, Stornierung | Unit | ✅ |
| | Status 2 ohne km → „Abschluss unvollständig“ → Nachtrag → Historie | Unit + Integration | ✅ |
| | Automatische Verschiebung in die Historie | E2E | ✅ |
| Zeiten/ETA | Nachträgliche Ereigniszeit (Pfeiltasten) | E2E | ✅ |
| | Verspätete Meldung: chronologisch, kein Rücksprung | Unit | ✅ |
| | Mitternacht, Folgetag, Zeitzone Lissabon, DST-Lücke/-Doppelstunde | Unit | ✅ |
| | ETA bei 3/7, ohne Statuswechsel aktualisieren, Zielbezug | Unit + E2E | ✅ |
| | ETA überholt bei Unterbrechung/Notfall | Unit | ✅ |
| Mitteilungen | Popup 60 s, Kenntnisnahme, Synchronisation | E2E (Popup + Kenntnisnahme) | ✅ |
| | Popup schließen ≠ gelesen; ungelesene bleiben nach Abschluss | Code + manuell | 🧪 |
| | Mehrere gleichzeitige Mitteilungen (Stapel, keine Überschreibung) | manuell | 🧪 |
| | Ton (Autoplay-Status sichtbar, ein Tab pro Arbeitsplatz) | manuell (Headless ohne Audio) | 🧪 |
| Notfall | Unbekanntes Zielkrankenhaus, Alarm bis Kenntnisnahme | E2E | ✅ |
| | Originalziel erhalten, Status bleibt | Unit | ✅ |
| | Stellvertretende Erfassung alarmiert, MOC-Ergänzung nicht | Code (Fehler gefunden und behoben) | ✅ |
| | Unbestätigte Übermittlung → Telefonhinweis | Code + manuell (Offline) | 🧪 |
| Live-Standort | Nur nach ausdrücklicher Freigabe, je Transport | Integration | ✅ |
| | Ende bei Übernachtung, keine Nachübertragung alter Positionen | Integration | ✅ |
| | MOC kann nicht aktivieren | Code (kein MOC-Endpunkt) | ✅ |
| | Verzögert/unterbrochen korrekt dargestellt | Unit | ✅ |
| | Verhalten bei gesperrtem Bildschirm (iOS/Android) | echte Geräte | ⬜ |
| Einmal-Standort | Zustimmung nötig, Ablehnung möglich, Position mit Genauigkeit | Integration + E2E | ✅ |
| | Sichtbarkeit 15 min, Löschung durch Serverjob | Integration | ✅ |
| | Vorzeitiges Beenden, Stornierung | Integration | ✅ |
| | Keine Dauerortung (Mindestabstand, Höchstzahl, offene Anfrage) | Unit + Integration | ✅ |
| | Abgelaufene Anfrage nicht verspätet beantwortbar | Integration | ✅ |
| | Keine Koordinaten in Ereignissen/Projektion/Export | Integration + E2E | ✅ |
| Sicherheit | Token anderer Transport/ungültig → 401 | Integration + E2E | ✅ |
| | Fall-ID allein berechtigt nicht (fremde Organisation) | Integration | ✅ |
| | Widerrufener Link ungültig | Integration | ✅ |
| | Idempotenz/Dubletten, Manipulation (gleiche ID, anderer Inhalt) | Integration | ✅ |
| | Append-only (UPDATE/DELETE scheitern) | Integration | ✅ |
| | Crew: keine Stornierung, keine internen Vermerke, keine fremden Korrekturen | Integration | ✅ |
| | CSRF (fremder Origin → 403, eigener → 401 ohne Login) | curl gegen laufenden Server | ✅ |
| | Pentest, DAST | extern | ⬜ |
| Zuverlässigkeit | SSE-Aktualisierung ohne Neuladen | E2E | ✅ |
| | Verbindungsabbruch erkannt, Vollabgleich nach Reconnect | manuell (Server neu starten) | 🧪 |
| | Offline-Outbox: ausstehend → bestätigt nach Wiederverbindung | E2E | ✅ |
| Kanäle | Parser: Anmeldung, Unterbrechung, Fortsetzung, verspätet, ETA, Abschluss, km, Fehlerfälle | Unit | ✅ |
| | Produktive Kanäle | – | ⬜ (nicht implementiert) |

## 3. Abnahmekriterien

Eine Funktion gilt erst als **abgenommen**, wenn (1) die automatisierten Tests grün sind, (2) die manuellen Prüfungen (🧪) durch eine fachlich verantwortliche Person auf echten Endgeräten erfolgt sind, (3) die Dokumentation aktuell ist und (4) bei Datenschutzbezug die Freigaben aus DATENSCHUTZKONZEPT §9 vorliegen. **Derzeit ist keine Funktion abgenommen.**

## 4. Manuelle Prüfliste vor Pilot

- [ ] iPhone (Safari) und Android (Chrome): Anmeldung per Link, Statusmeldung, Notfall, Offline in Funkloch
- [ ] Live-Standort bei gesperrtem Bildschirm, App im Hintergrund, Energiesparmodus – Ergebnis dokumentieren
- [ ] Zwei MOC-Arbeitsplätze: Kenntnisnahme synchron, Ton nur einmal je Arbeitsplatz (zwei Tabs)
- [ ] Großer Monitor im Leitstellenmodus, Lesbarkeit aus 3 m
- [ ] Bildschirmleser/Tastaturbedienung (Statusknöpfe, Dialoge)
- [ ] Regressionstest Routenkalkulation (Berechnung, Admin, Reports)
