# OpenCode Guided Review — Terminal-MVP

TUI-only Plugin für **OpenCode V2.4.1**. Ergänzt den eingebauten Diff-Viewer um eine **separate** `/review`-Ansicht; verändert den eingebauten Viewer nicht.

## Funktionen

- Ein durchgängiger Lesestream: Erklärung und zugehörige Code-Stellen direkt untereinander, ohne getrennte Dateiauswahl.
- Thematische, dateiübergreifende Schritte: Verhalten, Datenfluss, Vertrag, Architekturentscheidung oder Randfall statt eine Summary pro Datei.
- Code-Ausschnitte einzeln aufklappbar, echte Hunk-Anker und Fortschritt „Gelesen“ pro Schritt.
- Session optional: eigene TUI-Seite vom Homescreen, Session-Panel innerhalb einer Session.
- Vergleichs-Base aus Branchliste/Default-Branch oder als manuell eingegebener Branch, Tag bzw. Commit.
- Diff-Umfang: Arbeitskopie, Branch inklusive lokaler Änderungen oder nur Branch-Commits.
- Drei Sortierungen für den Rohdiff / weitere Änderungen: empfohlene Lesereihenfolge, Dateipfad, Änderungsumfang. Die KI-Schritte behalten ihre inhaltliche Reihenfolge.
- Ohne KI: Datenmodell → Konfiguration → Implementierung → Tests → Dokumentation → Lockfiles.
- Auf Knopfdruck: Überblick, zusammenhängender Walkthrough und wenige belegte Beobachtungen (Entscheidung, Aufwand, Einschränkung, Unterschied zwischen Pfaden, nicht belegte Zusage). Keine generische Prüfliste oder Sicherheitsbewertung.
- Gewähltes OpenCode-Modell inklusive Variante; ohne Auswahl wird das konfigurierte Default-Modell verwendet. Projektbezogene Provider werden unterstützt.
- Die KI-Generierung verwendet eine isolierte temporäre Projekt-Session, die anschließend gelöscht wird. Keine vorhandene Chat-Historie wird übernommen; du musst keine Session öffnen.
- Abbrechen beim Schließen/Refresh; Überprüfung des Änderungsstands nach der Generierung.
- Sortierpräferenz bleibt gespeichert; Diffs und Summaries bleiben nur im Panel-Speicher.

## Laden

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

Die Dependencies sind hier bereits installiert. Nach einem Kopieren auf einen anderen Rechner im Plugin-Verzeichnis `bun install --frozen-lockfile` ausführen und den Pfad anpassen. Die TUI wird aus TypeScript/TSX durch OpenCode geladen; kein separater Build nötig.

## Bedienung

OpenCode in einem Git-/VCS-Projekt starten und `/review` ausführen. Alternativ in der Command Palette **Guided Review öffnen** auswählen. Eine Session ist nicht erforderlich: Ohne Session öffnet sich eine eigene Fullscreen-Seite, mit Session das Review-Panel.

| Taste | Aktion |
|---|---|
| `↑` / `↓` | Im Lesestream scrollen |
| `Page Up` / `Page Down` | Seitenweise scrollen |
| `n` / `p` | Zum nächsten / vorherigen Aspekt springen (vor der KI: Datei) |
| `Enter` | Code-Stellen des aktiven Schritts auf-/zuklappen |
| `e` | Alle Code-Stellen auf-/zuklappen |
| `Space` | Aktiven Schritt als gelesen / ungelesen markieren |
| `s` | Rohdiff-/Rest-Sortierung wechseln |
| `g` | KI-Walkthrough generieren, nach Bestätigung |
| `r` | Diffs aktualisieren; laufende Generierung abbrechen |
| `d` | Diff-Umfang auswählen |
| `b` | Base auswählen (inkl. Default-Branch) oder Ref manuell eingeben |
| `f` | Fullscreen / Seitenpanel wechseln (nur innerhalb einer Session) |
| `Esc` | Panel schließen bzw. zum Homescreen zurück |

Mit Maus/Trackpad einfach durchscrollen. Auf **▸ Code** klicken, um genau diesen Ausschnitt direkt bei der Erklärung zu öffnen. Auf **[ ] Gelesen** klicken, um den Schritt abzuhaken. Alle Erklärungen bleiben sichtbar; keine Dateiauswahl oben mit separatem Diff unten.

Eine Datei kann Code zu mehreren Aspekten beitragen; ein Aspekt kann Stellen aus mehreren Dateien verbinden. Tests gehören nach Möglichkeit direkt zum beschriebenen Verhalten. Jeder Hunk darf nur einem Schritt zugeordnet sein. **Weitere Änderungen** enthält ausgelassene, generierte, sensible und unvollständige Stellen – nichts wird durch die KI-Zusammenfassung versteckt.

### Vergleich gegen den Default-Branch

`b` drücken und den als **Default-Branch** markierten Eintrag auswählen, z. B. `origin/main`. Die Auswahl wechselt aus der Arbeitskopie-Ansicht automatisch zu **Branch + lokale Änderungen**. Mit `d` kann anschließend **Nur Branch-Commits** gewählt werden.

- **Arbeitskopie:** HEAD → Arbeitskopie, einschließlich staged/unstaged/untracked.
- **Branch + lokale Änderungen:** Merge-Base mit der gewählten Base → Arbeitskopie.
- **Nur Branch-Commits:** Merge-Base mit der gewählten Base → HEAD, ohne lokale Änderungen.

Es ist also ein branchbezogener Merge-Base-Vergleich, kein direkter Vergleich des Base-Tips mit HEAD. **Repository-Base automatisch** überlässt OpenCode die Base-Wahl; das muss nicht der Default-Branch sein. Die Branchliste enthält bis zu 200 Einträge; andere Refs können manuell eingegeben werden. Das Plugin führt kein `git fetch` aus: Remote-Refs entsprechen dem zuletzt lokal verfügbaren Stand.

## Umfang und Grenzen

- Anfangsquelle ist **HEAD → Arbeitskopie**; Base und Diff-Umfang können mit `b`/`d` geändert werden. Keine isolierte Staging-Ansicht und kein Session-Turn-Diff.
- Base/Umfang gelten für die geöffnete Review-Ansicht und werden nicht dauerhaft gespeichert. Beim Wechsel werden laufende Generierungen abgebrochen und alte Summaries verworfen.
- Änderungen außerhalb einer Generierung werden erst mit `r` geladen. Während der Generierung wird der Stand nochmals geprüft; veraltete Antworten werden verworfen.
- Der Diff enthält drei Kontextzeilen. Binärdateien und upstream gekürzte Diffs haben entsprechend wenig/keinen interpretierbaren Inhalt.
- Je aufgeklapptem Ausschnitt werden maximal 800 Diff-Zeilen dargestellt; die Grenze wird sichtbar angezeigt.
- Der KI-Digest hat ein Budget von ca. 60.000 Zeichen. Größere Diffs werden **vor dem Modellaufruf abgelehnt**, nicht still gekürzt. Sensible und konservativ erkannte generierte Dateien (Lockfiles, `.min.js/.min.css`, `.snap`) werden ausgeschlossen. Unvollständige Hunks werden nicht an die KI gesendet; vollständige Hunks einer teilweise gelieferten Datei können verwendet werden.
- Der KI-Bericht kann Hunks auslassen. Sie bleiben unter **Weitere Änderungen** zugänglich und bekommen keine erfundene Erklärung. Code und Dateipfade werden aus den tatsächlichen Ankern aufgelöst, nicht aus KI-generierten Snippets übernommen.
- Ohne KI wird ein sortierter Rohdiff mit eingeklappten Code-Stellen angezeigt; thematische Erklärungen entstehen erst nach `g`.
- KI-Summaries sind Review-Hilfen, keine verifizierten Sicherheitsbefunde. Die Generierung kann Kosten verursachen und nutzt OpenCodes transiente Session-Generierung, ohne Chat-Nachrichten hinzuzufügen.
- Die temporäre Session wird nach Erfolg, Fehler oder Abbruch gelöscht. Sie kann kurz in der Sessionliste erscheinen. Bei einem harten Prozessabbruch oder nicht erreichbarem Server kann sie zurückbleiben (Titel: `Guided Review (temporär)`).
- Kein Syntax-Highlighting innerhalb der Diff-Zeilen, kein Inline-Kommentar-/Hunk-Workflow und keine Änderung am eingebauten Diff-Viewer.

## Datenschutz

Vor jedem KI-Aufruf wird angezeigt, an welchen Provider/Modell die ausgewählten Diffs gesendet werden. Bekannte sensible Dateinamen (`.env*`, private Schlüssel, Credentials, Secrets-Verzeichnisse etc.) sind von der Generierung ausgeschlossen, bleiben aber lokal im Review sichtbar.

**Das ist keine Inhaltsredaktion:** Ein Passwort in `src/config.ts` würde mitgesendet. Vorher den Diff prüfen. Die isolierte Session übernimmt keine bestehenden Chat-Nachrichten; OpenCode kann konfigurierte Projekt-/Agent-Anweisungen als Modellkontext hinzufügen. Diffs und generierte Texte werden nicht als Session-Nachrichten gespeichert; der Modellprovider kann seine eigene Aufbewahrungsrichtlinie haben. Das Plugin benutzt die bestehende authentifizierte OpenCode-Verbindung und braucht keinen eigenen API-Key.

## Entwicklung

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
```

Dateien:

- `src/tui.tsx`: Panel, Keybindings, OpenCode-Client-Aufrufe, Request-Lifecycle.
- `src/stream.tsx`: Scrollbarer Walkthrough, aufklappbare Code-Stellen, Rest-Diffs, Gelesen-Fortschritt.
- `src/generate.ts`: Projektbezogene Generierung und Bereinigung der temporären Session.
- `src/review.ts`: Hunk-Index, thematischer Prompt, Sortierung, Budget, Secret-Dateifilter, JSON-/Ankervalidierung, Snapshot-Hash.
- `tests/review.test.ts`: Tests der Review-Logik.
- `tests/tui.test.tsx`: Echter OpenTUI-Test-Renderer mit gemocktem OpenCode-Client; prüft Anzeige, Navigation, Sortierung, Base/Umfang, sessionlose Route, Default-Modell, Generierung, veraltete Ergebnisse und Abbruch.

Die Tests rufen keinen Modellprovider auf. Die tatsächliche KI-Qualität und das Laden im laufenden OpenCode müssen zusätzlich interaktiv geprüft werden.

API-Referenzen: [TUI-Plugins](https://opencode.ai/docs/build/plugins/cli), [OpenCode-Client](https://opencode.ai/docs/build/client). Recherche und Unterschiede zu OpenChamber: [docs/openchamber-research.md](./docs/openchamber-research.md).
