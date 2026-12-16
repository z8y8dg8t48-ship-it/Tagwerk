
## Mitschriften-Journal (25.11.)

Gegen Datenverlust bei Mitschriften (schlechte Verbindung, App im Hintergrund beendet, gleichzeitige Bearbeitung auf zwei Geräten):

- `src/journal.js`: Jede Eingabe im Mitschrift-Dialog wird (400 ms entprappelt, außerdem bei Seitenwechsel/Hintergrund) in die IndexedDB `tagwerk-journal` geschrieben – Store `latest` (jüngster Stand je Mitschrift) und `versions` (Verlauf, 60 Fassungen bzw. 90 Tage je Mitschrift). Neue Mitschriften bekommen ihre ID schon beim Öffnen. Die Zeile „Im Gerät gesichert …“ im Dialog bestätigt jeden Schreibvorgang.
- `L.reconcileJournal(state, entries, now)`: beim Start und nach jedem Abgleich (`setState`). Fehlt eine Mitschrift im Bestand, kommt sie zurück – außer sie wurde absichtlich gelöscht (Journal-Kennzeichen durch „Löschen“/„Abbrechen“ oder Löschvermerk jünger als die letzte Eingabe). Ist die Journalfassung jünger, ersetzt sie den Bestand; ist der Bestand jünger, aber ohne den Journaltext, wird dieser als „andere Fassung“ angehängt.
- `L.mergeMinutes` im Abgleich: Bei zwei Fassungen derselben Mitschrift gewinnt die jüngere, enthält sie den Text der älteren nicht, wird er angehängt (enthält die ältere die jüngere vollständig, zählt sie als vollständiger Text – Geräteuhren). Fragen werden vereinigt. Es kann also zu einer Dopplung kommen, nie zu einem Verlust.
- „Sicherungen“ → „Mitschriften-Verlauf“: jede Fassung aus dem Journal lässt sich zurückholen (rückgängig machbar).

## Dynamische Spalten

Die Listenspalten eines Projekts richten sich nach ihrem Inhalt: `colWidth()` schätzt aus Länge der Aufgabentexte (längste Zeile, abgefedert durch den Durchschnitt) eine Wunschbreite (170–400 px); `pageInfo()` packt die Spalten der Reihe nach auf Seiten, bis die Fensterbreite erreicht ist (2–7 je Seite), und setzt `grid-template-columns` anteilig. Auf dem Handy bleibt eine Spalte je Bildschirmbreite.

## Tests

`npm test` führt `test/logic.test.js` aus (Kernfunktionen, Abgleich, Journal, E-Mail-Erkennung). Der ursprüngliche größere Testsatz ging mit der Arbeitsumgebung am 25.11. verloren.

## Arbeitswoche (27.11.)

Einstellungen → „Arbeitswoche“: Auswahl der Wochentage (Mo–So), die zur Arbeitswoche zählen (`settings.workdays`, 1 = Mo … 7 = So, je Gerät). Die Ansicht „n Tage“ zeigt genau diese Tage (eine Arbeitswoche ab heute, freie Tage ausgeblendet; „7 Tage“ zeigt alles). `L.setWorkdays()` speist `isWeekend`/`workdayFrom`/`stepWorkday`/`daysForSpan`; `rollover` schiebt offene Aufgaben auf `workdayFrom(today)`, also an freien Tagen auf den nächsten Arbeitstag (Mo–Do: Donnerstag → Montag). Beim Ändern der Auswahl werden offene Aufgaben auf nun freien Tagen sofort verschoben.

## Alle Mitschriften als Word (01.12.)

`Docx.buildMany({title, project, intro, items})` erzeugt eine Word-Datei mit Titelseite (Projekt, Zeitraum, Inhaltsliste) und je Mitschrift einem Abschnitt auf neuer Seite (Überschrift 1 = Titel, Datum/Zeit/Teilnehmer, Text; Überschriften des Textes rücken eine Ebene tiefer). `Docx.build(m)` bleibt der Einzel-Export. Auslöser: Knopf „Word“ im Kopf der Spalte Mitschriften (`exportAllMinutes(p)`), chronologisch sortiert; Dateiname „Besprechungsprotokolle <Projekt> <Datum>.docx“.

## Mini-Ansicht „Heute“ (11.12.)

Adresse mit `#mini` (oder Symbol oben links) zeigt nur die Aufgaben von heute (überfällige Fristen, geplante, wiederkehrende) mit Abhaken, Anlegen und Umsortieren – als eigenes kleines Fenster (`window.open(..., 'popup,width=380,height=640')`) oder, wenn das nicht geht, im aktuellen Fenster. Fenster derselben Adresse teilen den Browserspeicher; Änderungen werden über das `storage`-Ereignis übernommen (bei ungespeicherten eigenen Änderungen per `L.merge`). Die Mini-Ansicht als Popup gleicht nicht selbst mit OneDrive ab, das macht das Hauptfenster.

Notizfeld der Aufgabe: wächst mit dem Text, höchstens bis die Knöpfe Löschen/Abbrechen/Speichern noch ins Fenster passen (`fitNotes`).

## Papierkorb für Aufgaben und Mitschriften (11.12.)

Gelöschte Aufgaben (einzeln oder mit einer gelöschten Liste) und Mitschriften wandern als Kopie in die abgeglichene Sammlung `bin` (`{id, kind:'todo'|'minute', item, at}`, 60 Tage). Reiter „Papierkorb“: Liste „Gelöschte Aufgaben und Mitschriften“ mit „Wiederherstellen“, × (endgültig) und „Papierkorb leeren“, darunter gelöschte Projekte. `L.restoreFromBin` setzt `updatedAt` neu und entfernt den Löschvermerk, sodass die Wiederherstellung den Abgleich gegen ältere Löschungen anderer Geräte gewinnt; fehlt das Projekt oder die Liste, kommt das Element ins aktuelle Projekt bzw. in die erste Aufgabenliste.

## Ausbau 16.12.

- **Quellcode in GitHub**: `.github/workflows/pages.yml` führt bei jedem Push auf `main` die Tests aus, baut `dist-web/` und veröffentlicht es auf GitHub Pages (Settings → Pages → Source „GitHub Actions“). `.gitignore` hält `node_modules/`, `dist/`, `dist-web/` heraus.
- **Tests**: `test/logic.test.js` + `test/more.test.js` (Datum, Arbeitstage, Schnelleingabe, Wiederholungen, Übertrag, Reihenfolge, Abgleich/Löschvermerke, Vorwärtskompatibilität, Suche mit Filtern, Fristen-Vorlauf, Mitschriften, Journal, Papierkorb, Urlaub, E-Mail-Erkennung).
- **Abgleich-Ampel** (`sync.js`, `.syncstat`): grün = alles in der Cloud, gelb = Änderungen warten/Übertragung läuft, grau = offline, rot = Fehler; Klick gleicht ab.
- **Outlook-Kalender** (Einstellungen, je Gerät, `localStorage tagwerk-kalender`): `GET /me/calendarView` (Berechtigung `Calendars.Read`, wird beim Einschalten per erneuter Anmeldung angefordert, `cfg.extraScopes`), Cache 10 min, nur lesend in Tagesspalten und Mini-Ansicht.
- **Gekennzeichnete Outlook-Mails** in „E-Mail → Aufgaben“ (`Mail.Read`): Liste `flag/flagStatus eq 'flagged'`, Text per `Prefer: outlook.body-content-type="text"`, zitierte Vorgänger-Mails werden abgeschnitten; übernommene Mails sind mit ✓ markiert.
- **Fristen-Vorlauf** (`todo.prep`, `L.syncPreps` bei jedem Speichern): Aufgabe „Vorbereiten: …“ (`prepFor`) n Arbeitstage vor der Frist; „in n T.“ unter dem Datum in der Liste Fristen.
- **Fragen → Nachfassen**: → je Frage oder „Offene → Nachfassen“; `questions[].taskId` verknüpft.
- **Mehrfachauswahl**: Strg-/⌘-Klick, Shift-Klick (Bereich in derselben Liste/Spalte); Leiste: Datum, Projekt, Abhaken, Löschen (Papierkorb); Esc.
- **Mitschrift-Vorlagen**: „Wie „…“ vom …“ übernimmt Titel, Teilnehmer, Überschriften, offene Fragen. **Teilnehmer-Vorschläge** nach Häufigkeit mit Firma.
- **Kopfzeile**: Suche, Menü ☰, Ampel. **Art** (Normal/Priorität/Frist/Nachfassen) statt Kästchen. **Suche mit Filtern** (`L.searchFiltered`).
