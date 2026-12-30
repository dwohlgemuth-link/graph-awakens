<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

<p align="center"><img src="docs/banner-de.png" alt="The Graph Awakens: Klick ein Kästchen in deinem GitHub-Graph. Es klickt zurück." width="100%"></p>

<p align="center">
  <a href="https://github.com/dwohlgemuth-link/graph-awakens/releases/latest"><img src="https://img.shields.io/github/v/release/dwohlgemuth-link/graph-awakens?style=flat-square&labelColor=0d1117&color=39d353&label=Version" alt="Neueste Version"></a>
  <img src="https://img.shields.io/badge/Manifest-V3-39d353?style=flat-square&labelColor=0d1117" alt="Manifest V3">
  <img src="https://img.shields.io/badge/Chrome%20%7C%20Edge-ab%20120-39d353?style=flat-square&labelColor=0d1117" alt="Chrome und Edge ab Version 120">
  <img src="https://img.shields.io/badge/Datensammlung-keine-39d353?style=flat-square&labelColor=0d1117" alt="Keine Datensammlung">
  <a href="LICENSE"><img src="https://img.shields.io/badge/Lizenz-MIT-39d353?style=flat-square&labelColor=0d1117" alt="MIT-Lizenz"></a>
</p>

**The Graph Awakens** ist eine Browser-Erweiterung für das echte github.com. Klick ein Kästchen in einem Contribution-Graph an: Die Kästchen fallen heraus, die Seite bekommt Risse und zersplittert, und aus den Teilen baut sich ein Monster. Dann brüllt es dir deine Contributions entgegen.

**[Live auf der Website ausprobieren](https://dwohlgemuth-link.github.io/graph-awakens/)** · **[Neuestes Release herunterladen](https://github.com/dwohlgemuth-link/graph-awakens/releases/latest)**

<p align="center"><img src="docs/demo.webp" alt="Animierte Demo: Die Seite zersplittert, das Monster entsteht, brüllt und schlägt auf den Boden" width="800"></p>
<p align="center"><sub>Mach beim Ausprobieren den Ton an.</sub></p>

## Highlights

- 🟩 **Deine Seite, dein Graph.** Die Scherben zeigen die Seite, die du gerade offen hattest, und das Brüllen schleudert Kästchen in deinen Graph-Farben heraus.
- 👹 **Ein Monster aus Würfeln.** Bis zu 14.000 Voxel, mit beweglichem Kiefer, pulsierendem Leuchten und blinzelnden Augen.
- 👀 **Es beobachtet dich.** Der Kopf folgt deiner Maus.
- 🔊 **Sound ohne Sounddateien.** Jeder Riss, jeder Blitz und jedes Brüllen entsteht live in deinem Browser.
- 🌱 **Klappt mit jedem Graph.** Auch ein fast leerer weckt etwas auf.
- 🔒 **Privat.** Kein Tracking, und nur eine einzige Frage an GitHub: Gibt es eine neue Version?

## Installieren

1. [**graph-awakens.zip**](https://github.com/dwohlgemuth-link/graph-awakens/releases/latest/download/graph-awakens.zip) aus dem neuesten Release herunterladen und entpacken.
2. `chrome://extensions` oder `edge://extensions` öffnen und den **Entwicklermodus** einschalten.
3. **Entpackte Erweiterung laden** wählen und den entpackten Ordner `graph-awakens` auswählen. Der Ordner muss dort und der Entwicklermodus an bleiben, denn der Browser lädt die Erweiterung von dort.
4. Die Erweiterung über das Puzzle-Symbol anpinnen.

**Updates:** Gibt es eine neue Version, steht am Symbol **NEW**. Unter Windows im Ordner der Erweiterung doppelt auf `update.cmd` klicken, sonst das ZIP herunterladen und über den Ordner entpacken. Beim nächsten Öffnen oder Neuladen einer Seite ist sie aktiv.

**Am Symbol steht ERR?** Der Ordner wurde verschoben, umbenannt oder gelöscht. Leg ihn an einen festen Ort und lade ihn neu.

## Aufwecken

1. Ein GitHub-Profil öffnen und zum Contribution-Graph scrollen. War die Seite schon vor der Installation offen, einmal neu laden.
2. Auf das Symbol der Erweiterung klicken. Ein grünes **ON** erscheint.
3. Ein beliebiges Kästchen anklicken. Ton an.

| Eingabe | Was passiert |
| --- | --- |
| Maus bewegen | Das Monster schaut dich an |
| Klick nach dem Intro | Es brüllt und schlägt auf den Boden, immer abwechselnd |
| <kbd>Esc</kbd> | Beendet die Show und stellt die Seite wieder her |

| Anzeige | Bedeutung |
| --- | --- |
| **ON** | Bereit, klick ein Kästchen an |
| **NO** | Das ist nicht github.com |
| **?** | Kein Contribution-Graph auf dieser Seite |
| **ERR** | Der Browser hat den Start blockiert |

> [!WARNING]
> Die Show enthält kurze Lichtblitze und starkes Kamerawackeln.

## Die Show

| Zeit | Szene |
| --- | --- |
| 0 s | Ein Kästchen beginnt zu zittern |
| 2,5 s | Es fällt, Risse breiten sich aus, die anderen Kästchen folgen |
| 5,5 s | Die Seite zersplittert |
| 7 s | Würfel steigen auf, Blitze schlagen ein, die Kamera umkreist das wachsende Monster |
| 10 s | Die Augen leuchten auf |
| 11 s | Das Brüllen |
| 14 s | Beide Fäuste treffen den Boden, und dein Bildschirm springt |

<table>
  <tr>
    <td><img src="docs/shatter.jpg" alt="Die Seite zersplittert"></td>
    <td><img src="docs/roar.jpg" alt="Das Monster brüllt"></td>
    <td><img src="docs/slam.jpg" alt="Die Fäuste treffen den Boden"></td>
  </tr>
</table>

## So funktioniert es

```mermaid
flowchart LR
  A[Kästchen anklicken] --> B[Sichtbare Kästchen auslesen]
  A --> C[Sichtbaren Tab aufnehmen]
  B --> D[Three.js-Szene über der Seite]
  C --> D
  D --> E[Physik, Scherben, Voxel]
  D --> F[Soundtrack mit Web Audio]
```

Das Content-Skript liest Datum, Stufe und Farbe der sichtbaren Kästchen. Der Service Worker nimmt den sichtbaren Tab auf, und dieses Bild wird zur Oberfläche der Scherben. Alles wird auf einer Zeichenfläche über der Seite dargestellt, GitHub selbst bleibt unverändert.

| Pfad | Aufgabe |
| --- | --- |
| `src/content.ts` | Findet den Graph und wartet auf den Klick |
| `src/background.ts` | Symbol, Anzeige und Aufnahme des Tabs |
| `src/scene.ts` | Zeitablauf und Darstellung |
| `src/scene/` | Physik, Risse, Monster, Kamera, Effekte |
| `src/audio.ts` | Live erzeugter Soundtrack |
| `src/_locales/` | Englische und deutsche Texte |
| `site/` | Website mit Live-Demo |

## Datenschutz

Die Erweiterung verlangt nur `activeTab`, `scripting` und `storage`. Beim Laden einer Seite (höchstens alle 10 Minuten) und beim Klick auf ihr Symbol fragt sie bei `api.github.com`, ob es eine neuere Version gibt; welche Seite du öffnest, erfährt sie nicht, und über dich oder die Seite wird nichts gesendet, GitHub sieht aber wie bei jedem Besuch deine IP-Adresse. Sie speichert nur, wann sie zuletzt nachgesehen und auf welche Version sie zuletzt gewechselt hat, verfolgt nichts und rührt dein GitHub-Konto nicht an. Das aufgenommene Bild bleibt im Arbeitsspeicher und wird am Ende der Show verworfen.

## Selbst bauen

```sh
npm ci
npm run check
npm run build
```

Die fertige Erweiterung landet in `dist/`, ohne Code von einem CDN zu laden.

**Releases** entstehen von selbst: Auf `main` pushen genügt. Hat sich die Erweiterung geändert, wird die nächste Version bestimmt, gebaut und veröffentlicht. Commits, die mit `feat:` beginnen, erhöhen die mittlere Zahl, alle anderen die letzte. Die Website wird bei jedem Push mit aktualisiert.

## Lizenz

[MIT](LICENSE). Begonnen mit GitHub Copilot Fusion in der GitHub-Copilot-App.

Inoffizielles Fanprojekt, nicht mit GitHub verbunden.
