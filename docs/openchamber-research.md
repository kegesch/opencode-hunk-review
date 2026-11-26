# OpenChamber: Recherche zum Walkthrough

Quellstand: [`3853549dff50329d78dcba89a5d6259ea11b6cea`](https://github.com/openchamber/openchamber/tree/3853549dff50329d78dcba89a5d6259ea11b6cea), abgerufen am 25. November 2026. Repository: `openchamber/openchamber`, MIT-Lizenz. Die folgenden Prinzipien sind recherchiert; das Plugin übernimmt keine OpenChamber-Runtime oder React-Komponenten.

## Was OpenChamber tatsächlich macht

1. **Hunks statt Dateien als Einheit.** `hunks.ts` zerlegt Patches und gibt Hunks inhaltsbasierte IDs. Der Modell-Digest verwendet kurze, request-lokale Aliase (`h1`, `h2`, …), die nach der Generierung auf echte Hunks aufgelöst werden.
2. **Lesepfad statt Dateisummaries.** Der Prompt fordert Kapitel und Stops aus zusammengehörigen Hunks, explizit dateiübergreifend. Tests sollen im Stop des belegten Verhaltens erscheinen.
3. **Erklärung statt generischer Review-Anweisungen.** Zwei bis vier Sätze beschreiben das geänderte Verhalten. Beobachtungen sind seltene Fakten zu Entscheidungen, Kosten, Einschränkungen, Asymmetrien oder nicht belegten Zusagen – keine Bug-Vermutungen.
4. **Ein scrollbarer Stream.** `WalkthroughStream.tsx` zeigt alle Stops nacheinander: Überschrift, Erklärung, Beobachtungen und echte Code-Hunks. Navigation springt zum Abschnitt, sie ersetzt nicht den gesamten Stream durch eine gewählte Datei.
5. **Rest-Abdeckung.** Nicht zugeordnete Hunks bleiben in einer eingeklappten Rest-Sektion zugänglich. Doppelte Anker werden verworfen.
6. **Keine stille Digest-Kürzung.** Generierte Dateien werden nach konservativen Dateinamensmustern ausgeschlossen. Zu große Digests führen zu einer Ablehnung statt einem Walkthrough über versteckte Ausschnitte.

Wichtig für den UI-Vergleich: Im untersuchten `WalkthroughStream.tsx` sind die Code-Runs eines regulären Stops unmittelbar im Stream gerendert; die Rest-Sektion ist eingeklappt. Die initial eingeklappten Code-Karten unseres Plugins sind eine zusätzliche Anpassung an den gewünschten Terminal-Lesefluss, keine behauptete 1:1-Kopie.

## Umsetzung in diesem MVP

- Flache thematische Schritte statt zusätzlicher Kapitel-/TOC-Spalten.
- Kurze Hunk-Aliase, die auf die unveränderten Patch-Ausschnitte des jeweiligen Requests aufgelöst werden.
- Mehrere Dateien pro Schritt und mehrere Schritte pro Datei möglich.
- Scrollstream mit sichtbaren Erklärungen, einzeln aufklappbaren Code-Stellen und optionalen Gelesen-Markierungen.
- Ein Hunk höchstens einmal; alle übrigen Stellen in „Weitere Änderungen“.
- Unvollständige Hunks werden nicht zum Modell geschickt. Seit der Mehrrequest-Erweiterung werden große Diffs und riesige Einzelhunks verlustfrei auf begrenzte Requests verteilt; validierte Teilanalysen werden anschließend zu einem globalen Lesepfad zusammengeführt.
- Bestehende Base-/Umfangsauswahl und sessionloser Zugriff bleiben erhalten.

## Bewusste Unterschiede / noch nicht umgesetzt

- OpenChamber hat stabile inhaltsbasierte Hunk-IDs, persistente Cache-Einträge, Kapitel, eigene Modell-/Sprachwahl und weiterlaufende Hintergrundjobs. Unser MVP hält nur den aktuellen Report im Speicher und verwirft ihn bei jeder Snapshot-/Vergleichsänderung; deshalb reichen request-lokale Anker.
- OpenChamber beurteilt die Kontextgröße anhand des Modells und lehnt zu große Digests ab. Der MVP verwendet dagegen ein festes Zeichenbudget pro Request und bei Bedarf mehrteilige Analyse plus hierarchische Zusammenführung; keine vollständige Token-Vorausberechnung.
- Keine PR-Provider, Inline-Kommentare, per-Hunk-Teilregenerierung oder zusätzliche Kontextzeilen aus vollständigen Dateien.
- Lesereihenfolge und Erklärungsqualität bleiben Modelloutput; die Validierung garantiert gültige Code-Anker, nicht die Wahrheit jeder Aussage.

## Primärquellen

- [Server-Architektur und Entscheidungen](https://github.com/openchamber/openchamber/blob/3853549dff50329d78dcba89a5d6259ea11b6cea/packages/web/server/lib/walkthrough/DOCUMENTATION.md)
- [Walkthrough-Prompt](https://github.com/openchamber/openchamber/blob/3853549dff50329d78dcba89a5d6259ea11b6cea/packages/web/server/lib/walkthrough/prompt.ts)
- [Hunk-Parser](https://github.com/openchamber/openchamber/blob/3853549dff50329d78dcba89a5d6259ea11b6cea/packages/web/server/lib/walkthrough/hunks.ts)
- [Scrollstream-Komponente](https://github.com/openchamber/openchamber/blob/3853549dff50329d78dcba89a5d6259ea11b6cea/packages/ui/src/components/views/walkthrough/WalkthroughStream.tsx)
- [UI-Architektur und Navigation](https://github.com/openchamber/openchamber/blob/3853549dff50329d78dcba89a5d6259ea11b6cea/packages/ui/src/components/views/walkthrough/DOCUMENTATION.md)
