# HomeStudio 3D

Wohnung oder Haus maßstabsgetreu planen, einrichten und in 3D begehen, direkt im Browser.
Die App ist eine Neuentwicklung auf Basis des Überarbeitungsplans in [`UEBERARBEITUNG.md`](./UEBERARBEITUNG.md).

## Funktionen

- **Projektarchiv:** Projekte anlegen (leer, per KI aus einem Foto, als Beispielhaus oder Beispielwohnung oder per JSON-Import), suchen, sortieren, duplizieren, exportieren und löschen. Die Vorschaukarten zeigen beschriftete Grundrisse.
- **Mehrere Etagen und Treppen:**
  - Etagen anlegen (leer oder mit den Außenwänden der Etage darunter), umbenennen, Raumhöhe einstellen, löschen.
  - Im Plan wird die Etage darunter blass eingeblendet, das erleichtert das Ausrichten.
  - Treppen aus der Bibliothek führen zur nächsten Etage. Decke und Boden erhalten automatisch eine Treppenöffnung.
  - In 3D lassen sich die oberen Etagen ein- und ausblenden.
  - In der Begehung läuft man die Treppe hinauf und hinunter oder wechselt per Knopf die Etage.
- **Grundriss (Plan):**
  - Räume als Rechteck aufziehen; die Wände entstehen automatisch, gemeinsame Wände nur einmal.
  - Wände als Linienzug zeichnen. Wer zum Startpunkt zurückkehrt, schließt die Form und legt einen Raum an.
  - Türen und Fenster per Tipp auf eine Wand setzen und entlang der Wand verschieben.
  - Wände parallel verschieben und Endpunkte ziehen. Angrenzende Wände und Räume wandern mit.
  - Möbel aus einer Bibliothek mit 60 Teilen (mit Suche und Kategorien, inklusive Garten und Außenbereich) platzieren, verschieben und drehen.
  - Strecken messen.
  - Raster- und Endpunktfang, automatisches Ausrichten auf horizontal und vertikal.
  - Maßketten und Raumbeschriftungen weichen einander aus und werden bei kleinem Zoom ausgeblendet.
  - Grundriss-Vorlage (Foto, Scan) einblenden und nachzeichnen.
- **3D:**
  - Die Kamera passt sich beim Öffnen automatisch an den Grundriss an.
  - Weiche Kamerafahrten zwischen Perspektive, Draufsicht, Vorne und Seite.
  - Drei Wanddarstellungen: Puppenhaus (Wände zur Kamera werden abgesenkt), Schnitt und volle Höhe.
  - Bodenbeläge, Fenster mit Glas und Rahmen, geöffnete Türblätter, weiche Schatten.
  - Objekte lassen sich direkt im 3D-Bild antippen und bearbeiten.
- **Begehung:**
  - Der Start liegt draußen vor der Haustür, mit Blick auf den Eingang. Der Knopf „Zur Haustür“ führt jederzeit dorthin zurück.
  - Steuerung mit WASD, Pfeiltasten oder Joystick. Ziehen dreht die Blickrichtung.
  - Ein Tipp auf den Boden lässt einen dorthin laufen.
  - Wände sind fest, Türen sind Durchgänge.
  - Beim Betreten eines Raums wird sein Name eingeblendet.
- **Bedienung am Handy:**
  - Werkzeugleiste am unteren Rand, Eigenschaften und Möbel als Bottom-Sheet.
  - Gesten: Pinch-Zoom und Pan mit zwei Fingern, Doppeltipp passt die Ansicht ein.
  - Kein Element überdeckt die Bedienleisten.
- **Allgemein:**
  - Rückgängig und Wiederholen.
  - Automatisches Speichern im Browser (localStorage).
  - Export als JSON und als 3D-Bild (PNG).
  - Dark Mode, der dem System folgt oder sich manuell umschalten lässt.

## KI-Funktionen (kostenlos, auf dem Gerät)

Im Panel „KI“ (und auf der Startseite über „Aus Foto erkennen“). Alles läuft im Browser, ohne Konto, ohne API-Schlüssel und ohne dass Bilder das Gerät verlassen.

- **Grundriss aus Bild:** Eine eigene Bilderkennung findet Wände, Räume, Türen und Fenster in geraden, kontrastreichen Plänen (Scan, Exposé, Screenshot). Mit der Wohnfläche als Angabe stimmen die Maße. Raumnamen werden geschätzt.
- **Grundriss aus Beschreibung:** Aus Angaben wie „3-Zimmer-Wohnung, 75 m², offene Küche, Gäste-WC“ entsteht ein Raumprogramm und daraus ein Grundriss mit Flur, Türen und Fenstern.
- **Raum einrichten:** Regeln je Raumtyp platzieren Möbel an Wänden und im Raum. Türschwenkbereiche bleiben frei, hohe Möbel stehen nicht vor Fenstern, und Sofa und Fernseher stehen sich gegenüber. Wünsche wie „Esstisch für 6, ohne Fernseher“ werden berücksichtigt.
- **Optional: KI-Modell im Browser.** Unter Einstellungen lässt sich ein freies Sprachmodell (Qwen 2.5, 1,5 Mrd. Parameter, ca. 1 GB einmaliger Download) einschalten. Es läuft lokal über WebGPU (iPadOS 26 und neuer, Chrome, Edge) und versteht freie Beschreibungen und Einrichtungswünsche besser. Die Geometrie kommt immer aus den lokalen Verfahren.

Grenzen: Schräg fotografierte Pläne, nur als Umriss gezeichnete Wände und nicht rechtwinklige Grundrisse werden schlecht erkannt.

## Standort und Umgebung

In den Projekteinstellungen unter „Standort & Umgebung“ lässt sich eine Adresse suchen oder der GPS-Standort des Geräts übernehmen.

**Fehlertolerante Ortssuche:**
- Schon beim Tippen erscheinen Vorschläge (Photon), auch bei Tippfehlern: „Kurfürstendam 2“ findet „Kurfürstendamm 20, 10719 Berlin“.
- Typische Schreibweisen werden korrigiert: „Hauptstr.“, „strasse“, „Hauptstr12“, „Muenchen“, vertippte Städtenamen wie „Berln“ oder „Frankfur am Mein“.
- Photon und Nominatim werden parallel gefragt, die Treffer zusammengeführt und nach Ähnlichkeit sortiert. Bei einer Korrektur steht „Meintest du: …“ darüber.
- Gibt es die Adresse nicht, zeigt die Suche die Straße oder den Ort („Genau diese Adresse gibt es nicht – ähnliche Treffer“).

**Automatisches Einpassen in die echte Umgebung:** Nach dem Setzen des Standorts vergleicht die App den Grundriss mit den Gebäuden aus OpenStreetMap und setzt die Immobilie passend ein:
- **Wohnung** (Projektname wie „Wohnung“, „Penthouse“ oder „Loft“, oder eine Gegend mit vielen mehrgeschossigen Häusern): Die Wohnung wird in ein passendes mehrgeschossiges Gebäude der Umgebung eingesetzt, auch wenn die Adresse auf der Straße liegt.
  - Mehrstöckige Wohnungen kommen in ein Gebäude, in das sie von oben gesehen hineinpassen und das genug Geschosse hat.
  - Wie eine echte Wohnung liegt sie mit einer Außenwand bündig an der Fassade: Die Fenster zeigen nach außen, die Wohnungstür zeigt ins Gebäude. Die Fassade läuft über die Außenwand der Wohnung weiter, nur ihre echten Fenster bleiben frei.
  - Das Haus steht darunter und darüber. Von der Seite sieht man das ganze Gebäude. Sobald man von oben hineinschaut, verschwinden die Stockwerke darüber und die Wohnung ist aufgeschnitten.
  - Die Begehung beginnt im Hausflur vor der Wohnungstür.
  - Das Stockwerk lässt sich unter „Stockwerk im Gebäude“ ändern.
- **Haus:** Ein vergleichbares Haus in der Straße wird durch das geplante Haus ersetzt. Das Grundstück reicht, soweit Platz ist, bis zu Nachbarn und Straße.
- Gibt es kein passendes Gebäude, wird ein freier Platz neben der nächsten Straße gesucht und das Haus parallel zur Straße gedreht.
- Unter „Art der Immobilie“ lässt sich Automatisch, Wohnung oder Haus wählen. „Neu in die Umgebung einpassen“ wiederholt den Abgleich; die Ausrichtung lässt sich auch von Hand ändern.

In 3D erscheint dann die **echte Umgebung** aus OpenStreetMap:
- Nachbarhäuser mit Putzfassaden, Fensterreihen pro Geschoss und Flach- oder Walmdach
- Straßen mit Gehwegen, Fuß- und Radwege
- Grünflächen, Parks, Wald und Wasser
- Bäume

Die Daten kommen von öffentlichen Overpass-Servern. Ist einer überlastet, fragt die App automatisch den nächsten. Sind alle nicht erreichbar, zeigt die 3D-Ansicht „Erneut versuchen“.

- ein **Himmel** mit **Sonnenstand** und passendem Schattenwurf.

**Zeitregler:** In 3D und in der Begehung lassen sich Tageszeit und Jahreszeit mit zwei Reglern verschieben, auch ohne gesetzten Standort (dann gilt die Mitte Deutschlands). Angezeigt werden Sonnenaufgang, Sonnenuntergang, Sonnenhöhe und Himmelsrichtung. Es gibt Schnellwahlen (Morgen, Mittag, Abend, Nacht; Frühling, Sommer, Herbst, Winter) und Zeitraffer für einen ganzen Tag oder ein ganzes Jahr.

**Licht in den Räumen** passt sich automatisch an:
- Tagsüber fällt Tageslicht durch jedes Außenfenster, mit Stärke und Farbe nach Sonnenstand (mittags kühl und hell, zur Dämmerung warm und schwächer).
- Zur Dämmerung schalten sich in jedem Raum warme Deckenleuchten ein, ebenso Steh- und Pendelleuchten.
- Im Zeitregler lässt sich „Licht innen“ auf Automatisch, An oder Aus stellen.

Links öffnen den Standort in Google Maps, Google Earth und OpenStreetMap. Google Maps lässt sich nicht kostenlos direkt einbinden, deshalb nutzt die App freie Kartendienste. Die Quellen stehen in der 3D-Ansicht. Im Plan zeigt ein Nordpfeil die Himmelsrichtung.

## Grundstück und Bewegungsrahmen

Um das Haus liegt ein Grundstück mit Rasen und optionaler Hecke. Der Abstand ist in den Projekteinstellungen einstellbar (Standard 10 m). In der 3D-Ansicht bleibt die Kamera auf das Grundstück gerichtet und zoomt nicht beliebig weit heraus. In der Begehung kann man sich nur innerhalb des Rahmens bewegen.

## Synchronisierung zwischen Geräten

Unter Einstellungen → Synchronisierung einen GitHub-Token mit dem Recht `gist` eintragen ([Token anlegen](https://github.com/settings/tokens/new?scopes=gist&description=HomeStudio%203D)). Die App legt in deinem Konto ein privates Gist an und gleicht darüber alle Projekte ab: beim Start, nach jeder Änderung und auf Knopfdruck. Auf jedem Gerät denselben Token eintragen.

- Pro Projekt gewinnt die neuere Fassung.
- Gelöschte Projekte werden auch auf den anderen Geräten entfernt.
- Ist im Editor ein Projekt offen, für das eine neuere Fassung eintrifft, wird sie sofort angezeigt.

## Entwicklung

```bash
npm install
npm run dev        # Entwicklungsserver auf http://localhost:5173
npm test           # Unit-Tests (Vitest)
npm run build      # Typprüfung und Produktions-Build nach dist/
npm run preview    # Build lokal ansehen
```

`dist/` ist eine rein statische Seite mit relativen Pfaden und Hash-Routing. Sie läuft auf jedem statischen Host, zum Beispiel GitHub Pages, Netlify oder einem einfachen Webserver.

### Veröffentlichen auf GitHub Pages

Der Workflow `.github/workflows/deploy.yml` testet, baut und veröffentlicht die App bei jedem Push auf `main`. Er lässt sich auch von Hand unter *Actions → Deploy to GitHub Pages → Run workflow* starten.

Einmalig einrichten: *Settings → Pages → Build and deployment → Source: GitHub Actions*. Die Seite erscheint danach unter `https://<benutzer>.github.io/<repo>/`.

### Tastenkürzel (Desktop)

| Taste | Aktion |
|---|---|
| `V` `R` `W` `T` `F` `M` | Auswahl, Raum, Wand, Tür, Fenster, Messen |
| `1` `2` `3` | Plan, 3D, Begehen |
| `Q` / `E` | Ausgewähltes Möbel um 15° drehen |
| `Entf` / `⌫` | Auswahl löschen |
| `Strg+D` | Möbel duplizieren |
| `Strg+Z` / `Strg+Umschalt+Z` | Rückgängig / Wiederholen |
| `Esc` | Werkzeug beenden, Auswahl aufheben, Begehung verlassen |
| `Leertaste` + Ziehen, Mausrad | Verschieben, Zoomen |

## Aufbau

```
src/
  model/        Datentypen, Geometrie, Wandaufbau, Beispielprojekte, Treppen, Speicherung, Zustand (zustand)
  ai/           Bilderkennung, Grundriss-Generator, Einrichtungsregeln, optionales Browser-Sprachmodell (WebLLM)
  sync/         Synchronisierung über ein privates GitHub-Gist
  geo/          Adresssuche, Kartenkacheln, Nachbarhäuser (OpenStreetMap), Sonnenstand
  components/   Archiv, Editor, Etagenleiste, Grundriss (SVG), Inspektor, Möbelbibliothek, KI-Panel, Einstellungen, 3D-Viewer, Joystick
  three/        3D-Modell aus dem Projekt erzeugen, Möbel-Modelle, prozedurale Materialien
  styles/       Designsystem (CSS-Variablen, hell und dunkel)
```

Alle Längen sind in Metern angegeben. Plan-Koordinaten (x, y) werden in 3D zu (x, z).

## Grenzen

- Treppen sind gerade Läufe. Podest- und Wendeltreppen gibt es noch nicht.
- Die Erkennung liefert einen Entwurf. Maße bitte prüfen; ohne Angabe der Wohnfläche wird der Maßstab geschätzt.
- Der GitHub-Token liegt unverschlüsselt im Browserspeicher. Auf geteilten Geräten nach der Nutzung entfernen.
- Bei gleichzeitiger Bearbeitung desselben Projekts auf zwei Geräten bleibt nur die neuere Fassung erhalten; es gibt keine Zusammenführung einzelner Änderungen.
