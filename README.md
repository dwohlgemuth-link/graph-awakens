<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

<p align="center"><img src="docs/banner-en.png" alt="The Graph Awakens: click one square on your GitHub graph. It clicks back." width="100%"></p>

<p align="center">
  <a href="https://github.com/dwohlgemuth-link/graph-awakens/releases/latest"><img src="https://img.shields.io/github/v/release/dwohlgemuth-link/graph-awakens?style=flat-square&labelColor=0d1117&color=39d353&label=version" alt="Latest version"></a>
  <img src="https://img.shields.io/badge/Manifest-V3-39d353?style=flat-square&labelColor=0d1117" alt="Manifest V3">
  <img src="https://img.shields.io/badge/Chrome%20%7C%20Edge-120%2B-39d353?style=flat-square&labelColor=0d1117" alt="Chrome and Edge 120 or newer">
  <img src="https://img.shields.io/badge/data%20collected-none-39d353?style=flat-square&labelColor=0d1117" alt="No data collected">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-39d353?style=flat-square&labelColor=0d1117" alt="MIT license"></a>
</p>

**The Graph Awakens** is a browser extension for the real github.com. Click one square on a contribution graph: the squares fall out, the page cracks and shatters, and a monster builds itself from the pieces. Then it roars your contributions back at you.

**[Try it live on the website](https://dwohlgemuth-link.github.io/graph-awakens/)** · **[Download the latest release](https://github.com/dwohlgemuth-link/graph-awakens/releases/latest)**

<p align="center"><img src="docs/demo.webp" alt="Animated demo: the page shatters, the monster assembles, roars and smashes the ground" width="800"></p>
<p align="center"><sub>Turn the sound on when you run it yourself.</sub></p>

## Highlights

- 🟩 **Your page, your graph.** The shards show the page you were looking at, and the roar spits out squares in your graph's own colors.
- 👹 **A monster made of cubes.** Up to 14,000 voxels with a hinged jaw, a beating glow and eyes that blink.
- 👀 **It watches you.** The head follows your mouse.
- 🔊 **Sound without sound files.** Every crack, zap and roar is synthesized live in your browser.
- 🌱 **Works with any graph.** Even a nearly empty one wakes something up.
- 🔒 **Private.** No tracking, and only one question to GitHub: is there a new version?

## Install

1. Download [**graph-awakens.zip**](https://github.com/dwohlgemuth-link/graph-awakens/releases/latest/download/graph-awakens.zip) from the latest release and unpack it.
2. Open `chrome://extensions` or `edge://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the unpacked `graph-awakens` folder. Leave the folder where it is and Developer mode on: the browser loads the extension from there.
4. Pin the extension through the puzzle icon.

**Updates:** when a new version is out, the icon shows **NEW**. On Windows, double-click `update.cmd` in the extension's folder; elsewhere, download the ZIP and unpack it over the folder. The next page you open or reload activates it.

**Icon shows ERR?** The folder was moved, renamed or deleted. Keep it in a permanent place and load it again.

## Wake it up

1. Open a GitHub profile and scroll to the contribution graph. Reload the page if it was open before you installed the extension.
2. Click the extension icon. A green **ON** appears.
3. Click any square. Sound on.

| Input | What happens |
| --- | --- |
| Move the mouse | The monster looks at you |
| Click, after the intro | It roars, then smashes the ground, in turns |
| <kbd>Esc</kbd> | Ends the show and restores the page |

| Badge | Meaning |
| --- | --- |
| **ON** | Ready, click a square |
| **NO** | This is not github.com |
| **?** | No contribution graph on this page |
| **ERR** | The browser blocked the start |

> [!WARNING]
> The show contains short light flashes and strong camera shake.

## The show

| Time | Scene |
| --- | --- |
| 0 s | One square starts to tremble |
| 2.5 s | It falls, cracks spread, the other squares follow |
| 5.5 s | The page shatters |
| 7 s | Cubes rise, lightning strikes, the camera circles the growing monster |
| 10 s | The eyes light up |
| 11 s | The roar |
| 14 s | Both fists hit the ground and your screen cracks |

<table>
  <tr>
    <td><img src="docs/shatter.jpg" alt="The page shatters"></td>
    <td><img src="docs/roar.jpg" alt="The monster roars"></td>
    <td><img src="docs/slam.jpg" alt="The fists hit the ground"></td>
  </tr>
</table>

## How it works

```mermaid
flowchart LR
  A[Click a square] --> B[Read the visible squares]
  A --> C[Capture the visible tab]
  B --> D[Three.js scene on top of the page]
  C --> D
  D --> E[Physics, shards, voxels]
  D --> F[Web Audio soundtrack]
```

The content script reads date, level and color of the visible squares. The service worker captures the visible tab, which becomes the texture of the shards. Everything is drawn on a canvas above the page, so GitHub itself is never changed.

| Path | Purpose |
| --- | --- |
| `src/content.ts` | Finds the graph, waits for the click |
| `src/background.ts` | Icon, badge and tab capture |
| `src/scene.ts` | Timeline and rendering |
| `src/scene/` | Physics, cracks, monster, camera, effects |
| `src/audio.ts` | Synthesized soundtrack |
| `src/_locales/` | English and German texts |
| `site/` | Website with the live demo |

## Privacy

The extension asks only for `activeTab`, `scripting` and `storage`. When a page loads (at most every 10 minutes) and when you click its icon, it asks `api.github.com` whether there is a newer version; it does not learn which page you opened and sends nothing about you or the page, but GitHub sees your IP address as with any visit. It stores only when it last checked and which version it last switched to, tracks nothing and does not touch your GitHub account. The captured image stays in memory and is discarded when the show ends.

## Build

```sh
npm ci
npm run check
npm run build
```

The finished extension is written to `dist/`, with no code loaded from a CDN.

**Releases** publish themselves: push to `main`, and if the extension changed, the next version is chosen, built and released. Commits starting with `feat:` raise the middle number, all others the last one. The website is updated with every push.

## License

[MIT](LICENSE). Started with GitHub Copilot Fusion in the GitHub Copilot app.

Unofficial fan project, not affiliated with GitHub.
