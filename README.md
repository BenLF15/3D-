# HomeStudio 3D

Wohnung oder Haus maßstabsgetreu planen, einrichten und in 3D begehen, direkt im Browser.
Die App ist eine Neuentwicklung auf Basis des Überarbeitungsplans in [`UEBERARBEITUNG.md`](./UEBERARBEITUNG.md).

## Funktionen

- **Projektarchiv:** Projekte anlegen (leer, als Beispielwohnung oder per JSON-Import), suchen, sortieren, duplizieren, exportieren und löschen. Die Vorschaukarten zeigen beschriftete Grundrisse.
- **Grundriss (Plan):**
  - Räume als Rechteck aufziehen; die Wände entstehen automatisch, gemeinsame Wände nur einmal.
  - Wände als Linienzug zeichnen. Wer zum Startpunkt zurückkehrt, schließt die Form und legt einen Raum an.
  - Türen und Fenster per Tipp auf eine Wand setzen und entlang der Wand verschieben.
  - Wände parallel verschieben und Endpunkte ziehen. Angrenzende Wände und Räume wandern mit.
  - Möbel aus einer Bibliothek mit 19 Typen platzieren, verschieben und drehen.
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
  - Der Start liegt in der Mitte des Wohnzimmers bzw. des größten Raums, auf 1,65 m Augenhöhe.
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
  model/        Datentypen, Geometrie, Wandaufbau, Beispielwohnung, Speicherung, Zustand (zustand)
  components/   Archiv, Editor, Grundriss (SVG), Inspektor, Möbelbibliothek, 3D-Viewer, Joystick
  three/        3D-Modell aus dem Projekt erzeugen, Möbel-Modelle, prozedurale Materialien
  styles/       Designsystem (CSS-Variablen, hell und dunkel)
```

Alle Längen sind in Metern angegeben. Plan-Koordinaten (x, y) werden in 3D zu (x, z).

## Noch nicht enthalten

- Mehrere Etagen und Treppen
- KI-Funktionen und automatische Erkennung von Grundrissen aus Fotos (die Vorlage muss von Hand nachgezeichnet werden)
- Synchronisierung zwischen Geräten (Projekte liegen nur im jeweiligen Browser; Austausch per JSON-Export)
