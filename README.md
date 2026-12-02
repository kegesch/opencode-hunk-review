# OpenCode Hunk Review — Terminal-MVP

[![CI](https://github.com/kegesch/opencode-hunk-review/actions/workflows/ci.yml/badge.svg)](https://github.com/kegesch/opencode-hunk-review/actions/workflows/ci.yml)

TUI-only Plugin für **OpenCode V2.4.1**. Ergänzt den eingebauten Diff-Viewer um eine **separate** `/hunk`-Ansicht; verändert den eingebauten Viewer nicht.

## Funktionen

- Ein durchgängiger Lesestream: Erklärung und zugehörige Code-Stellen direkt untereinander, ohne getrennte Dateiauswahl.
- Einklappbare Übersicht der berührten Pfadgruppen mit Dateianzahl und Änderungsumfang; Dateien führen direkt zu den Original-Diffs, auch ohne KI.
- Thematische, dateiübergreifende Schritte: Verhalten, Datenfluss, Vertrag, Architekturentscheidung oder Randfall statt eine Summary pro Datei.
- Code-Ausschnitte einzeln aufklappbar, echte Hunk-Anker und Fortschritt „Gelesen“ pro Schritt.
- Hunks direkt inline mit mehrzeiligen Kommentaren annotieren, Kommentare sammeln, bearbeiten und nach Vorschau als eine Nachricht an den Agenten schicken: standardmäßig in die aktuelle Unterhaltung, optional in eine separate Review-Session.
- Große Änderungen werden automatisch in mehrere begrenzte Modell-Requests aufgeteilt und anschließend zu einem Lesepfad zusammengeführt – kein festes Gesamtlimit von 60.000 Zeichen mehr.
- Fertige Teilanalysen erscheinen sofort: bereits lesen und Code aufklappen, während die nächsten Analysen und die Zusammenführung laufen.
- Theme-basierte Kartenansicht mit hinterlegten Schritten, abgerundeten Rahmen, klarer Typografie, farbigen Diff-Zeilen und Gelesen-Fortschrittsleiste. Der aktive Schritt ist über seinen Akzentrahmen erkennbar; Hell-/Dunkel- und Live-Themewechsel werden übernommen.
- Aufgeklappte Hunks verwenden OpenTUIs native Diff-Komponente wie der interne OpenCode-Viewer: echte Zeilennummern, getrennte Änderungszeichen, Syntax-Highlighting nach Dateityp und Theme-basierte Diff-Hintergründe.
- Animierter Spinner mit laufender Phase und verstrichener Zeit während KI-Generierung und Diff-Laden.
- Session optional: eigene TUI-Seite vom Homescreen, Session-Panel innerhalb einer Session.
- Vergleichs-Base aus Branchliste/Default-Branch oder als manuell eingegebener Branch, Tag bzw. Commit.
- Diff-Umfang: Arbeitskopie, Branch inklusive lokaler Änderungen oder nur Branch-Commits.
- Drei Sortierungen für Walkthrough, Rohdiff und weitere Änderungen: empfohlene Lesereihenfolge, Dateipfad, Änderungsumfang. Thematische Schritte bleiben als Gruppen zusammen; „Lesereihenfolge“ stellt den ursprünglichen KI-Pfad wieder her.
- Ohne KI: Datenmodell → Konfiguration → Implementierung → Tests → Dokumentation → Lockfiles.
- Auf Knopfdruck: Überblick, zusammenhängender Walkthrough und wenige belegte Beobachtungen (Entscheidung, Aufwand, Einschränkung, Unterschied zwischen Pfaden, nicht belegte Zusage). Keine generische Prüfliste oder Sicherheitsbewertung.
- Gewähltes OpenCode-Modell inklusive Variante; ohne Auswahl wird das konfigurierte Default-Modell verwendet. Projektbezogene Provider werden unterstützt.
- Die KI-Generierung verwendet eine isolierte temporäre Projekt-Session, die anschließend gelöscht wird. Keine vorhandene Chat-Historie wird übernommen; du musst keine Session öffnen.
- Abbrechen beim Schließen/Refresh; Überprüfung des Änderungsstands nach der Generierung.
- Sortierpräferenz bleibt gespeichert; Diffs und Summaries bleiben nur im Panel-Speicher.

## Installation

Für **OpenCode V2.4.1** direkt aus dem versionierten GitHub-Release installieren:

```sh
opencode plugin add github:kegesch/opencode-hunk-review#v0.1.0
```

Danach in einem Git-Projekt `/hunk` ausführen. OpenCode installiert die Dependencies und erkennt
den TUI-only Einstieg; kein Checkout, manueller Build oder npm-Login nötig. Konfiguration wird live
geladen; bei Bedarf `/reload` verwenden.

Releases: [GitHub](https://github.com/kegesch/opencode-hunk-review/releases).
Das Paket heißt `opencode-hunk-review`; die interne Plugin-ID bleibt `guided-review`, damit bestehende
Präferenzen erhalten bleiben. Das MVP ist derzeit **nicht auf npm veröffentlicht**.

### Docker Sandboxes / sbx Kit v3

Das Mixin in `sandbox/opencode-hunk-review` benötigt den `opencode`-Workload und installiert
das gepinnte Plugin-Release als Sandbox-Agent. Kein lokaler Checkout des Kits nötig:

```sh
sbx create --name hunk-review opencode /path/to/project \
  --kit 'git+https://github.com/kegesch/opencode-hunk-review.git#ref=main&dir=sandbox/opencode-hunk-review'
sbx run --name hunk-review
```

Voraussetzung: sbx ≥ 0.45 und ein v3 OpenCode-Workload mit OpenCode V2.4.1.
Details zu Validierung, OCI-Veröffentlichung und bestehenden Sandboxes: [sbx Kit](./docs/sandbox-kit.md).

### Lokale Entwicklung

In `~/.config/opencode/cli.json` den **absoluten Plugin-Pfad** zur bestehenden `plugins`-Liste hinzufügen, ohne andere Einstellungen zu ersetzen:

```json
{
  "plugins": ["/home/jonas/Work/opencode-guided-review"]
}
```

Das ist ein TUI-only Plugin: **`cli.json`, nicht `opencode.json`**. OpenCode lädt Konfigurationsänderungen automatisch; bei Bedarf `/reload` verwenden.

Alternativ temporär, ohne Konfigurationsdateien zu ändern:

```sh
OPENCODE_CLI_CONFIG_CONTENT='{"plugins":["/home/jonas/Work/opencode-guided-review"]}' opencode
```

Im lokalen Checkout zuerst `bun install --frozen-lockfile` mit **Bun 1.4.5** ausführen und den Pfad anpassen. Die TUI wird aus TypeScript/TSX durch OpenCode geladen; kein separater Build nötig. Die Pfade oben sind Beispiele, nicht portable Installationspfade.

## Bedienung

OpenCode in einem Git-/VCS-Projekt starten und `/hunk` ausführen. Alternativ in der Command Palette **Guided Review öffnen** auswählen. Eine Session ist nicht erforderlich: Ohne Session öffnet sich eine eigene Fullscreen-Seite, mit Session das Review-Panel.

| Taste | Aktion |
|---|---|
| `↑` / `↓` | Im Lesestream scrollen |
| `Page Up` / `Page Down` | Seitenweise scrollen |
| `n` / `p` | Zum nächsten / vorherigen Aspekt springen (vor der KI: Datei) |
| `Enter` | Code-Stellen des aktiven Schritts auf-/zuklappen |
| `e` | Alle Code-Stellen auf-/zuklappen |
| `Space` | Aktiven Schritt als gelesen / ungelesen markieren |
| `s` | Walkthrough-/Diff-Sortierung wechseln |
| `m` | Modul-Navigation öffnen / verlassen: `↑` / `↓` wählen, `Enter` öffnet Gruppen bzw. springt zur Datei |
| `/` | Im Rohdiff nach Dateiname oder Pfad suchen und zur ausgewählten Datei springen |
| `g` | KI-Walkthrough generieren, nach Bestätigung |
| `r` | Diffs aktualisieren; laufende Generierung abbrechen |
| `d` | Diff-Umfang auswählen |
| `b` | Base auswählen (inkl. Default-Branch) oder Ref manuell eingeben |
| `c` | Gesammelte Kommentare anzeigen, bearbeiten, löschen oder übergeben |
| `f` | Fullscreen / Seitenpanel wechseln (nur innerhalb einer Session) |
| `Esc` | Panel schließen bzw. zum Homescreen zurück |

Mit Maus/Trackpad einfach durchscrollen. Auf **▸ Code** klicken, um genau diesen Ausschnitt direkt bei der Erklärung zu öffnen. Auf **[ ] Gelesen** klicken, um den Schritt abzuhaken. Alle Erklärungen bleiben sichtbar; keine Dateiauswahl oben mit separatem Diff unten.

Eine Datei kann Code zu mehreren Aspekten beitragen; ein Aspekt kann Stellen aus mehreren Dateien verbinden. Tests gehören nach Möglichkeit direkt zum beschriebenen Verhalten. Jeder Hunk darf nur einem Schritt zugeordnet sein. **Weitere Änderungen** enthält ausgelassene, generierte, sensible und unvollständige Stellen – nichts wird durch die KI-Zusammenfassung versteckt.

### Dateien nach Pfad

Die zunächst eingeklappte Übersicht am Anfang des Lesestreams gruppiert die Dateien des angezeigten Diff-Stands nach Pfaden. Verzeichnis-Ketten ohne Verzweigung werden zusammengezogen; Unterordner mit mindestens zwei geänderten Dateien werden separat aufgeführt, einzelne Dateien bleiben bei der übergeordneten Gruppe. Root-Dateien stehen unter **Root**. Gruppen zählen ihre Unterordner mit. Auf die Überschrift oder Gruppe klicken zum Ein-/Ausklappen; eine Datei öffnet ihre Code-Stellen und springt zum ersten passenden Abschnitt. Im Walkthrough springt sie zum ersten passenden Schritt, andernfalls zu **Weitere Änderungen**. Alternativ `m` für die Tastaturnavigation drücken.

Die Gruppen sind eine lokale Pfadheuristik, keine erkannten fachlichen Module oder Abhängigkeiten; unveränderte Abnehmer und ein tatsächlicher Blast Radius werden nicht ermittelt. Ein bestehender Walkthrough und seine Modulübersicht behalten ihren ursprünglichen Diff-Stand; die bestehende Warnung zeigt Änderungen auf Disk an.

### Kommentare sammeln und an den Agenten übergeben

Mit **[+ Kommentar]** direkt am Hunk ein mehrzeiliges Inline-Feld öffnen – ohne Dialog, Hunk-Auswahlschritt oder `a`-Shortcut. **Enter** fügt eine neue Zeile ein, **Speichern / Ctrl+Enter** übernimmt den Kommentar in die Sammlung, **Abbrechen / Esc** verwirft nur den aktuellen Entwurf. Speichern sendet noch keine Nachricht. Während der Eingabe werden Review-Shortcuts nicht ausgelöst. Bestehende Kommentare lassen sich mit **Bearbeiten** ebenfalls inline ändern oder mit **Entfernen** löschen.

Kommentare gelten zunächst für den ganzen Hunk. Die native Diff-Komponente bietet keine öffentliche Schnittstelle für Hover-Buttons pro Zeile; Zeilenkommentare und Drag-Auswahl sind deshalb vorerst nicht Teil der Bedienung. Bereits vorhandene Zeilenanker bleiben beim Bearbeiten und Übergeben erhalten.

Kommentare erscheinen bei ihrem Original-Code. `c` öffnet **Kommentare** zum Bearbeiten/Löschen und zur Übergabe; die Bearbeitung selbst erfolgt inline, auch wenn der Original-Hunk inzwischen nicht mehr im Lesestream vorkommt. Die gespeicherte Sammlung bleibt im TUI-Speicher pro Projektverzeichnis und Ausgangs-Session erhalten, auch nach Panel-Schließen, Refresh, Vergleichswechsel oder Plugin-Reload. Beim Beenden der TUI wird sie verworfen; sie wird nicht auf Disk gespeichert. Noch nicht gespeicherte Entwürfe bleiben bei einem Diff-Refresh an ihrem Original-Hunk hängen, werden aber beim Schließen der Ansicht verworfen.

Unter `c` → **Kommentare an Agent übergeben …** stehen beide Ziele zur Auswahl: **Aktuelle Unterhaltung** ist innerhalb einer Session der Standard; **Separate Review-Session** ist immer verfügbar und ohne Ausgangs-Session vorausgewählt. Die scrollbare Vorschau enthält alle Kommentare, Pfade, Zeilenbereiche und vollständigen Original-Hunks einschließlich Diff-Basis und Veraltet-Markierung. **Enter** bzw. **Kommentare senden** bestätigt die Übergabe, `Esc` bricht ab. Enter sendet nur in der Vorschau; im Lesestream klappt es weiterhin Code auf. Die OpenCode-2.4.1-TUI-API bietet keinen gezielten Composer-Entwurfszugriff: Dies sendet nach Bestätigung direkt **eine Chat-Nachricht**, nicht einen Entwurf. Läuft der Agent bereits, wird die Nachricht eingereiht statt seine Arbeit zu unterbrechen.

Der Auftrag verlangt Review und Vorschläge, **keine Codeänderungen**. In der aktuellen Unterhaltung bleiben Historie, Agent und Berechtigungen aktiv; die Anweisung ist keine technische Schreibsperre. Eine separate Session übernimmt keine Chat-Historie, nutzt das gewählte Modell bzw. Projekt-Default und sperrt alle Tools; sie kann daher nur den beigefügten Code analysieren. Sie bleibt als normale Unterhaltung gespeichert und wird nach erfolgreicher Übergabe geöffnet, nicht wie die Walkthrough-Session gelöscht.

Bei verändertem Code oder anderem Vergleich bleiben Kommentare an ihren Original-Hunks verankert und werden als veraltet gekennzeichnet; positionsabhängige Hunk-IDs werden nicht zum Neuverankern verwendet. Der Diff wird vor der Vorschau und direkt vor der Übergabe neu geprüft. Ändert er sich während der Vorschau, muss die Sammlung erneut geöffnet werden. Nur nach erfolgreicher Übergabe wird die gesendete Sammlung geleert. Bei Transportfehlern bleibt sie erhalten; vor erneutem Senden den genannten Chat auf möglicherweise bereits zugestellte Nachrichten prüfen.

Bekannte Secret-Dateinamen dürfen lokal kommentiert werden, blockieren aber die Übergabe, bis die betreffenden Kommentare entfernt wurden. Secrets in anderen Dateien werden nicht erkannt. Das vollständige Nachrichtenbudget beträgt 60.000 Zeichen; zu große Sammlungen werden abgelehnt, niemals still gekürzt. Die Übergabe speichert Code und Kommentare als Chat-Nachricht und sendet sie an den Session-Provider; sie kann Modellkosten verursachen.

**Original-Code nur einmal pro Hunk:** Die Nachricht enthält eine `comments`-Liste und eine `hunks`-Liste. Jeder Kommentar verweist mit `hunkId` auf genau einen vollständigen Original-Hunk. Mehrere Kommentare zur selben Stelle teilen diesen Code, behalten aber ihre eigenen Zeilenanker, Snapshots, Vergleiche und Veraltet-Markierungen. Unterschiedliche Code-Stände, Dateipfade oder Vollständigkeit werden nicht zusammengelegt. Die Vorschau zeigt Kommentaranzahl, Anzahl eindeutiger Hunks, Nachrichtenlänge und vermiedene doppelte Hunk-Übertragungen. Das 60.000-Zeichen-Budget wird erst nach der Deduplizierung geprüft; Code wird weiterhin nicht gekürzt.

`s` sortiert auch bereits generierte Schritte: **Dateipfad** verwendet den alphabetisch ersten Pfad eines Schritts, **Änderungsumfang** dessen tatsächlich hinzugefügte/entfernte Hunk-Zeilen. Die Code-Ausschnitte innerhalb eines Schritts folgen derselben Sortierung. Erklärung und Anker bleiben unverändert; aufgeklappter Code und Gelesen-Markierungen bleiben erhalten. Ein manueller Sortierwechsel zeigt den Anfang des neu sortierten Streams.

### Große Diffs: mehrere Requests

Kleine Änderungen benötigen weiterhin genau einen Modellaufruf. Größere Änderungen werden automatisch auf mehrere Analyse-Requests verteilt. Die Bestätigung nennt deren Anzahl vorab und weist auf zusätzliche Zusammenführungs-Requests und Modellkosten hin.

Die Aufteilung zählt den vollständig JSON-serialisierten Input inklusive Escaping. Ein einzelner sehr großer Hunk wird an Zeilengrenzen (bei extrem langen Einzelzeilen auch innerhalb der Zeile) verlustfrei in nummerierte Teile zerlegt. Die KI sieht jeweils nur dieses Teilstück, mit Original-Hunk-ID und Kennzeichnung des Teilkontexts. Der aufgeklappte Code im Review bleibt der originale vollständige Hunk, nicht ein KI-Snippet.

Nach den Analysen bekommt ein weiterer Request ihre validierten Erklärungen und Anker – **nicht noch einmal den gesamten Code** – und verbindet sie zu einem gemeinsamen Lesepfad. Sind auch diese Texte zu groß, erfolgt die Zusammenführung hierarchisch in bis zu drei Ebenen. Requests laufen nacheinander, um Provider-Ratelimits zu schonen; „Code-Analyse X/Y“ und „Lesepfad zusammenführen“ zeigen den Fortschritt.

**Schon während der Generierung lesen:** Nach jedem abgeschlossenen Analyse-Request werden seine validierten Schritte sofort zum Lesestream hinzugefügt. Sie sind als **vorläufig** gekennzeichnet und beziehen sich auf den geladenen Diff-Stand. Während der Zusammenführung bleibt dieser Lesestream sichtbar; erst nach der abschließenden Diff-Prüfung wird er durch den gemeinsamen Walkthrough ersetzt. Neue Ergebnisse setzen weder Scrollposition noch aufgeklappten Code zurück. Gelesen-Markierungen bleiben für unveränderte Erklärungen erhalten, auch wenn sich deren Schritt-Nummer ändert. Erweiterte, neu formulierte oder zusammengeführte Erklärungen müssen erneut gelesen werden.

Das ist eine Anzeige pro abgeschlossenem Request, **kein Token-Streaming**: Bei kleinen Diffs mit einem einzigen Request erscheint die Erklärung weiterhin erst nach dessen Antwort. Bei Abbruch oder Analysefehler werden vorläufige Ergebnisse verworfen; eine fehlgeschlagene Zusammenführung kann weiterhin auf die gültigen Teilanalysen zurückfallen. Ein Walkthrough wird durch Prompts, Session-Updates oder Dateiänderungen nicht verworfen: Er bleibt lesbar, und eine Warnung oben zeigt den Hinweis **r neu laden** bzw. **g neu generieren**.

Eine Zusammenführung darf bereits erklärte Anker nicht verlieren. Bei ungültigem Output, Providerfehler oder ausbleibender Größenreduktion bleibt ein ausdrücklich gekennzeichneter Lesestream der ursprünglichen Teilanalysen erhalten. Erklärungen über verschiedene Teile desselben Hunks werden dabei zusammengeführt, nicht verworfen. Ein Abbruch stoppt die übrige Request-Kette; beim Abschluss wird der Diff-Stand wie bisher nochmals geprüft.

Mehrstufige Analysen können Zusammenhänge über Request-Grenzen weniger zuverlässig erkennen als ein Modell, das den ganzen Diff auf einmal sieht. Der feste Betrag ist jetzt eine **Request-Grenze**, keine Gesamtgrenze und keine modellgenaue Tokenberechnung.

### Vergleich gegen den Default-Branch

`b` drücken und den als **Default-Branch** markierten Eintrag auswählen, z. B. `origin/main`. Die Auswahl wechselt aus der Arbeitskopie-Ansicht automatisch zu **Branch + lokale Änderungen**. Mit `d` kann anschließend **Nur Branch-Commits** gewählt werden.

- **Arbeitskopie:** HEAD → Arbeitskopie, einschließlich staged/unstaged/untracked.
- **Branch + lokale Änderungen:** Merge-Base mit der gewählten Base → Arbeitskopie.
- **Nur Branch-Commits:** Merge-Base mit der gewählten Base → HEAD, ohne lokale Änderungen.

Es ist also ein branchbezogener Merge-Base-Vergleich, kein direkter Vergleich des Base-Tips mit HEAD. **Repository-Base automatisch** überlässt OpenCode die Base-Wahl; das muss nicht der Default-Branch sein. Die Branchliste enthält bis zu 200 Einträge; andere Refs können manuell eingegeben werden. Das Plugin führt kein `git fetch` aus: Remote-Refs entsprechen dem zuletzt lokal verfügbaren Stand.

## Umfang und Grenzen

- Anfangsquelle ist **HEAD → Arbeitskopie**; Base und Diff-Umfang können mit `b`/`d` geändert werden. Keine isolierte Staging-Ansicht und kein Session-Turn-Diff.
- Base/Umfang gelten für die geöffnete Review-Ansicht und werden nicht dauerhaft gespeichert. Beim Wechsel werden laufende Generierungen abgebrochen und alte Summaries verworfen.
- Dateiänderungen werden live erkannt und als Warnung oben angezeigt; geladen werden sie mit `r`. Ein bestehender Walkthrough bleibt sichtbar, bis er mit `g` neu generiert wird. Während der Generierung wird der Stand am Ende geprüft und ein veränderter Diff-Stand als Warnung markiert.
- Der Diff enthält drei Kontextzeilen. Binärdateien und upstream gekürzte Diffs haben entsprechend wenig/keinen interpretierbaren Inhalt.
- Je aufgeklapptem Ausschnitt werden maximal 800 Diff-Zeilen dargestellt; die Grenze wird sichtbar angezeigt.
- Pro Request gilt ein Budget von ca. 60.000 Zeichen inklusive Walkthrough-Anweisungen und JSON-Escaping; konfigurierte Projekt-/Agent-Anweisungen kommen serverseitig hinzu. Größere Diffs werden automatisch auf mehrere Requests verteilt, nicht still gekürzt. Sensible und konservativ erkannte generierte Dateien (Lockfiles, `.min.js/.min.css`, `.snap`) werden ausgeschlossen. Unvollständige Hunks werden nicht an die KI gesendet; vollständige Hunks einer teilweise gelieferten Datei können verwendet werden.
- Der KI-Bericht kann Hunks auslassen. Sie bleiben unter **Weitere Änderungen** zugänglich und bekommen keine erfundene Erklärung. Code und Dateipfade werden aus den tatsächlichen Ankern aufgelöst, nicht aus KI-generierten Snippets übernommen.
- Ohne KI wird ein sortierter Rohdiff mit eingeklappten Code-Stellen angezeigt; thematische Erklärungen entstehen erst nach `g`.
- KI-Summaries sind Review-Hilfen, keine verifizierten Sicherheitsbefunde. Die Generierung kann Kosten verursachen und nutzt OpenCodes transiente Session-Generierung, ohne Chat-Nachrichten hinzuzufügen.
- Die temporäre Session wird nach Erfolg, Fehler oder Abbruch gelöscht. Sie kann kurz in der Sessionliste erscheinen. Bei einem harten Prozessabbruch oder nicht erreichbarem Server kann sie zurückbleiben (Titel: `Guided Review (temporär)`).
- Syntax-Highlighting verwendet OpenTUIs Sprachparser und die Syntaxfarben des OpenCode-Themes. Unbekannte Dateitypen bleiben lesbarer Klartext; Metadaten, Binärhinweise und unvollständige Hunks werden unverändert als Rohdiff dargestellt. Kommentare sind auf die separate `/hunk`-Ansicht beschränkt; keine Änderung am eingebauten Diff-Viewer.
- Schriftart und Schriftgröße bestimmt das Terminal. Das Plugin verbessert die Texthierarchie mit Fettdruck, Abständen und begrenzter Zeilenbreite für Erklärungen, verändert aber keine Terminal- oder Desktop-Einstellungen.

## Datenschutz

Vor jedem KI-Aufruf wird angezeigt, an welchen Provider/Modell die ausgewählten Diffs gesendet werden. Bekannte sensible Dateinamen (`.env*`, private Schlüssel, Credentials, Secrets-Verzeichnisse etc.) sind von der Generierung ausgeschlossen, bleiben aber lokal im Review sichtbar.

**Das ist keine Inhaltsredaktion:** Ein Passwort in `src/config.ts` würde mitgesendet. Vorher den Diff prüfen. Die isolierte Session übernimmt keine bestehenden Chat-Nachrichten; OpenCode kann konfigurierte Projekt-/Agent-Anweisungen als Modellkontext hinzufügen. Bei der Walkthrough-Generierung werden Diffs und generierte Texte nicht als Session-Nachrichten gespeichert; die Kommentarübergabe dagegen speichert Kommentare und Original-Code als Chat-Nachricht. Der Modellprovider kann seine eigene Aufbewahrungsrichtlinie haben. Das Plugin benutzt die bestehende authentifizierte OpenCode-Verbindung und braucht keinen eigenen API-Key.

## Entwicklung

```sh
bun install --frozen-lockfile
bun run check
```

Feature-orientierte Architektur:

- `src/tui.tsx`: Schlanker Plugin-Einstieg mit Route, Panel und `/hunk`-Registrierung.
- `src/features/diff/`: Original-Diffs, Hunk-Index, Snapshot-Hash, Dateifilter und native Diff-Anzeige.
- `src/features/walkthrough/`: Report-Modell, Prompt-/Budgetplanung, Ankervalidierung, Mehrteilanalyse und temporäre Projekt-Session.
- `src/features/review/`: Review-Ansicht, Vergleichsauswahl, Request-Lifecycle, Sortierung und Lesestream.
- `src/shared/`: Terminal-Textbereinigung, Themefarben und Laufstatus.
- `scripts/check-architecture.ts`: Verbotene Slice-Abhängigkeiten und Importzyklen verhindern.
- `scripts/check-package.ts`: Tarball packen, isoliert installieren und exportiertes Plugin mit `/hunk` laden.

`bun run check` führt Typecheck, Architekturprüfung, Tests und Paket-Smoke-Test aus.
Die Paketprüfung benötigt npm und Registry-Zugriff; die übrigen Tests rufen keinen Modellprovider auf.
CI prüft Linux und macOS. Windows ist nicht Teil der getesteten MVP-Plattformen.

Tests:

- `tests/review.test.ts`: Tests der Review-Logik.
- `tests/walkthrough.test.ts`: Request-Budgets, verlustfreie Hunk-Aufteilung, globale/hierarchische Zusammenführung, Fallback und Abbruch der Request-Kette.
- `tests/tui.test.tsx`: Echter OpenTUI-Test-Renderer mit gemocktem OpenCode-Client; prüft Anzeige, Navigation, Sortierung, Base/Umfang, sessionlose Route, Default-Modell, Generierung, veraltete Ergebnisse und Abbruch.
- `tests/stream.test.tsx`: Prüft schrittweise Updates ohne Scroll-/Navigations-Reset, aufgeklappten Code und Gelesen-Markierungen bei neuen bzw. umgruppierten Schritten.
- `tests/hunk-diff.test.tsx`: Native Diff-Zeilennummern, Syntaxfarben mit gemocktem Sprachparser und Anzeigegrenzen ohne Veränderung der Original-Hunks.
- `tests/spinner.test.tsx`: Animation, Phasenwechsel und Entfernen des Laufstatus beim Abschluss.

Die Tests rufen keinen Modellprovider auf. Die tatsächliche KI-Qualität und das Laden im laufenden OpenCode müssen zusätzlich interaktiv geprüft werden.

Details: [Architektur](./docs/architecture.md), [Release-Prozess](./docs/releasing.md), [Changelog](./CHANGELOG.md).
Lizenz: `UNLICENSED`; es wurde keine offene Lizenz ohne Entscheidung des Autors hinzugefügt.

API-Referenzen: [TUI-Plugins](https://opencode.ai/docs/build/plugins/cli), [OpenCode-Client](https://opencode.ai/docs/build/client). Recherche und Unterschiede zu OpenChamber: [docs/openchamber-research.md](./docs/openchamber-research.md).
