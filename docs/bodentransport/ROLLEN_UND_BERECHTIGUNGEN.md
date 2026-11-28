# Rollen und Berechtigungen – Bodentransport

Durchsetzung ausschließlich serverseitig (`src/lib/gt/server/access.ts`). Die Oberfläche blendet nur aus.

| Aktion | Transportpartner (Gerät mit Crew-Token) | MOC (`GROUND_TRANSPORT_MOC`) | Administrator (Rolle ADMIN) | Disponent ohne Modulrecht |
|---|---|---|---|---|
| Transport anmelden | ✅ nur über Organisations-Link der eigenen Organisation | ✅ vorbereiten | nur mit Modulrecht | ❌ |
| Transport lesen | ✅ **nur** die auf dem Gerät freigeschalteten | ✅ alle | nur mit Modulrecht | ❌ |
| Status, ETA, Mitteilung, Unterbrechung, Wegpunkte, Notfall | ✅ eigener Transport | ✅ stellvertretend (Kanal „MOC“) | nur mit Modulrecht | ❌ |
| Eigene Einträge korrigieren | ✅ (nach Abschluss 72 h: Korrektur, Mitteilung, km, Abschlussmeldung) | ✅ alle außer Systemeinträgen | – | ❌ |
| Stornieren | ❌ (nur „Abbrechen“ mit Grund) | ✅ | – | ❌ |
| Interne Vermerke | ❌ nicht sichtbar | ✅ | – | ❌ |
| Selbstanmeldung bestätigen | ❌ | ✅ | – | ❌ |
| Live-Standort aktivieren | ✅ ausdrücklich, je Transport | ❌ **technisch unmöglich** | ❌ | ❌ |
| Einmalige Standortanfrage | beantworten/ablehnen | ✅ anfragen/stornieren | – | ❌ |
| Kenntnisnahme | – | ✅ (Person + Zeit) | – | ❌ |
| Historie, Export | eigene abgeschlossene Transporte auf dem Gerät | ✅ (Export auditiert) | – | ❌ |
| Zugangslinks erzeugen/widerrufen | ❌ | ✅ | – | ❌ |
| Modulrechte vergeben, Einstellungen, Standortfunktionen abschalten | ❌ | ❌ | ✅ (auditiert) | ❌ |
| Patientendokumentation | ❌ kein Zugriff | ❌ (eigenes System, eigene Konten) | ❌ | ❌ |

- Das Modulrecht ist eine **ausdrückliche Zusatzberechtigung** und wird nicht automatisch mit der Rolle Admin vergeben (Least Privilege).
- Entzug oder Deaktivierung beendet alle Sitzungen sofort (`sessionVersion`).
- Transportpartner haben bewusst **keine Konten** (Vorgabe „ohne Registrierung“). Eine organisationsweite Übersicht für Partner-Disponenten wäre ein optionales späteres Partnerkonto.
