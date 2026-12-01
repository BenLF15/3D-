# HomeStudio 3D – Überarbeitungsplan

Getestet am 01.12.2026: https://homestudio3d-t84okyps.manus.space/
Desktop mit 1440×900, iPhone 13 (390×844), Beispielwohnung „3 Zimmer“.
Die 3D-Tests liefen in einem Headless-Browser mit Software-Rendering. Punkte mit (prüfen) bitte am echten Gerät bestätigen.

---

## 1. Fehler / Bugs (zuerst beheben)

| # | Wo | Problem | Fix |
|---|----|---------|-----|
| B1 | Begehung | Die Kamera startet direkt vor bzw. in einer Wand. Man sieht nur eine graue Fläche, und W/Joystick bewegen sichtbar nichts. (prüfen) | Startpunkt in die Mitte des größten Raums bzw. hinter die Eingangstür setzen, auf Augenhöhe 1,65 m, Blick in den Raum. Kollision so, dass man nie in einer Wand startet. |
| B2 | 3D-Ansicht | Das Modell ist nicht zentriert. Es hängt rechts unten und ist angeschnitten, links ist alles leer. | Beim Öffnen und bei „Reset“ die Kamera auf die Bounding-Box des Grundrisses ausrichten („zoom to fit“). Das Inspektor-Panel bei der Berechnung abziehen. |
| B3 | 3D, Desktop | Die Ansichtsleiste unten ist links abgeschnitten („…spektive“) und kollidiert mit dem „Winter“-Badge. | Leiste innerhalb der Canvas-Breite zentrieren und notfalls horizontal scrollbar machen. Badge nicht über Bedienelemente legen. |
| B4 | Mobil, überall | Der schwebende „Festives Winter“-Button überdeckt die untere Werkzeugleiste („Fenster“ ist nicht lesbar), im Archiv auch den Import-Button. | Auf Mobil ausblenden oder in ein Menü verschieben. Mindestens die Höhe der Toolbar plus safe-area als Abstand einhalten. |
| B5 | Mobil, Werkzeugleiste | „Treppe“ und „Maßband“ sind abgeschnitten, und es gibt keinen Hinweis, dass man scrollen kann. | Weniger Werkzeuge direkt zeigen (Auswählen, Wand, Raum, Tür, Fenster) und den Rest unter „Mehr“ sammeln. Alternativ einen Fade-Rand als Scroll-Hinweis einbauen. |
| B6 | Mobil, Inspektor | Der Tab „KI“ überlappt das Schließen-X. | Das X in eine eigene Kopfzeile setzen oder die Tabs scrollbar machen. |
| B7 | 3D / Begehung | Die Plan-Werkzeuge (Wand, Raum, Tür …) bleiben in 3D und in der Begehung sichtbar, haben dort aber keine Funktion. | In 3D nur die 3D-Werkzeuge zeigen, in der Begehung nur Joystick, Etage und „Beenden“. |
| B8 | Begehung, Desktop | Der Inspektor bleibt offen und belegt rund 25 % der Breite. | Beim Start der Begehung den Inspektor einklappen und Vollbild anbieten. |
| B9 | Konsole | `THREE.Clock` ist veraltet, `PCFSoftShadowMap` wurde entfernt und fällt auf `PCFShadowMap` zurück. Dazu kommt „GPU stall due to ReadPixels“. | `THREE.Timer` verwenden und den Schattentyp explizit setzen. ReadPixels nicht pro Frame aufrufen, etwa für Thumbnails oder Picking. |
| B10 | Texte | Im Inspektor steht auf Mobil „…mit den Werkzeugen **links** weiter“, die Werkzeuge liegen dort aber unten. | Den Text je nach Layout anpassen. |

## 2. Bedienung am Handy

- **Titel:** Der Titel wird zu „Beisp…“ abgeschnitten. Auf Mobil sollte der Titel eine eigene Zeile bekommen oder der Moduswechsel (Plan/3D/Einrichtung) in die untere Leiste wandern.
- **Plan-Beschriftung:** Bei kleinem Zoom überlappen Maßketten, Raumnamen und Flächen, etwa bei Küche, Bad und Gäste-WC. Ab einem Zoom unter ca. 40 px/m sollten Maße ausgeblendet und nur Raumnamen gezeigt werden. Kollidierende Labels sollten ausweichen.
- **Gesten:** Gebraucht werden Pinch-Zoom, Zwei-Finger-Pan, Doppeltipp zum Einpassen und Long-Press für ein Kontextmenü (Löschen, Duplizieren, Drehen).
- **Inspektor als Bottom-Sheet:** Statt eines Panels über die volle Höhe sollte der Inspektor als Bottom-Sheet mit drei Höhen (Peek, halb, voll) erscheinen, damit der Plan sichtbar bleibt.
- **Touch-Ziele:** Alle Touch-Ziele sollten mindestens 44×44 px groß sein. Die Etagen-Buttons „+“ und „Duplizieren“ sind zu klein.
- **Begehung:** Der Joystick sollte links liegen und rechts ein Wischfeld zum Umsehen. Die „Etage“-Buttons sollten nur erscheinen, wenn es mehrere Etagen gibt.

## 3. 3D-Ansicht & Begehung

- **Kamera:** Beim Öffnen sollte die Kamera automatisch einpassen (siehe B2). Die Ansichten (Perspektive, Draufsicht …) sollten weich animiert wechseln.
- **Wände:** Wände zur Kamera hin sollten automatisch abgesenkt oder durchsichtig werden (Dollhouse-Modus), damit man nicht in Wände schaut.
- **Licht:** Ein Umgebungslicht (HDRI/RoomEnvironment), weiche Schatten und ein leichtes Ambient Occlusion lassen die Räume aktuell flach wirken.
- **Fenster:** Sie sollten sichtbares Glas und Laibungen bekommen. Fensterbänke ragen derzeit nach außen und wirken wie Heizkörper.
- **Begehung:** Nötig sind Kollision mit Wänden, Türen als Durchgänge, ein Raumname-Toast beim Betreten eines Raums und Teleport per Tipp auf den Boden.
- **Performance:** Gleiche Möbel sollten per Instancing gezeichnet werden. Die Pixel-Ratio sollte auf Mobil auf 1,5 begrenzt werden, und ohne Interaktion sollte nur bei Bedarf gerendert werden.

## 4. Design / Optik

Das Grunddesign mit warmem Off-White, Instrument Serif, Inter und Mono-Zahlen ist stimmig und sollte erhalten bleiben. Verbesserungen:

- **Startseite:** Auf Mobil fehlt im Header der Import. Die Kennzahlen-Kacheln (1 Projekt / 7 Räume / 70 m²) bringen bei einem einzigen Projekt wenig. Besser wäre ein großer CTA „Neues Projekt“ mit drei Wegen: Zeichnen, Aus Foto/Exposé, Vorlage.
- **Projektkarte:** Die Vorschau zeigt nur Rechtecke ohne Raumnamen. Besser wären ein 3D-Thumbnail oder ein Grundriss mit Labels und Türen.
- **Leerer Zustand:** Ohne Projekte braucht es eine kurze Anleitung in drei Schritten.
- **Hierarchie in der Kopfzeile des Editors:** „AI Studio“, „Pro Studio“, die Modi und Export stehen gleichrangig nebeneinander. Die Modi sollten das primäre Element sein, die Studios ein sekundäres Menü.
- **Kontrast:** Mono-Labels wie „Gespeichert“ und Maßangaben sind sehr hell (unter WCAG AA). Sie sollten etwas dunkler werden.
- **Dark Mode:** Die Farbvariablen gibt es bereits (`theme-color #24211F`). Ein Dark Theme wäre ein schneller Gewinn.
- **Saison-Badge („Winter“):** Es ist doppelt vorhanden (links und rechts) und wirkt wie ein Fremdkörper. Eines sollte reichen, gern dezent im Header.

---

## Prompt für Manus (zum Einfügen)

> Überarbeite HomeStudio 3D. Behalte das bestehende Farb- und Schriftsystem bei. Priorität in dieser Reihenfolge:
>
> 1. **Bugs:** Begehung startet in einer Wand → Startpunkt in die Raummitte auf 1,65 m Augenhöhe, Blick in den Raum, Kollision mit Wänden. 3D-Ansicht beim Öffnen und bei „Reset“ automatisch auf den Grundriss einpassen (Breite des Inspektors berücksichtigen). Die Ansichtsleiste in 3D darf nicht abgeschnitten werden. Der „Festives Winter“-Button darf keine Bedienelemente überdecken: auf Mobil ausblenden und nur ein Badge zeigen. Plan-Werkzeuge in 3D und Begehung ausblenden. Inspektor beim Start der Begehung einklappen. Im Mobil-Inspektor überlappt der Tab „KI“ das Schließen-X. Den Hinweistext „Werkzeuge links“ auf Mobil anpassen. Bei Three.js THREE.Timer statt Clock verwenden und den Schattentyp explizit setzen.
> 2. **Mobil:** Werkzeugleiste unten auf 5 Werkzeuge plus „Mehr“ reduzieren. Inspektor als Bottom-Sheet mit drei Höhen. Pinch-Zoom, Zwei-Finger-Pan, Doppeltipp zum Einpassen, Long-Press-Kontextmenü. Touch-Ziele mindestens 44 px. Plan-Labels bei kleinem Zoom entzerren (Maße ausblenden, Labels ausweichen lassen). Projekttitel nicht abschneiden.
> 3. **3D:** Dollhouse-Modus (Wände zur Kamera hin absenken), weiche Animation zwischen den Kameraansichten, RoomEnvironment-Licht und weiche Schatten, Fenster mit Glas und Laibung. In der Begehung Teleport per Tipp auf den Boden und einen Raumnamen-Toast. Pixel-Ratio auf Mobil auf 1,5 begrenzen, Instancing für gleiche Möbel.
> 4. **Design:** Startseite mit klarem CTA „Neues Projekt“ (Zeichnen / Aus Foto / Vorlage) und einem leeren Zustand mit Anleitung. Projektkarten mit beschrifteter Grundriss- oder 3D-Vorschau. Im Editor-Header die Modi Plan/3D/Einrichtung primär, AI/Pro Studio als sekundäres Menü. Kontrast der hellen Mono-Labels auf WCAG AA anheben. Dark Mode ergänzen.
