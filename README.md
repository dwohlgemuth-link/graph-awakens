# The Graph Awakens

An Edge/Chrome extension that turns a GitHub contribution graph into a brief, local WebGL voxel-monster sequence.

![The page shatters](docs/shatter.jpg)
![The monster roars](docs/roar.jpg)
![The fists hit the ground](docs/slam.jpg)

*Frames rendered on the included demo page.*

## Try it

1. Download or clone this repository and use the included `dist/` folder.
2. In Edge, open `edge://extensions`; in Chrome, open `chrome://extensions`.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select this repository's `dist/` folder.
5. Open a GitHub profile (reload it if it was already open) and scroll to the contribution graph.
6. Click the extension icon. A green **ON** badge appears.
7. Click a contribution square and turn your sound on.

| Input | What happens |
| --- | --- |
| Move the mouse | The monster looks at your pointer |
| Click (after the intro) | It roars, then smashes the ground, in turns |
| **Esc** | Stops and restores the page |

The badge shows **NO** outside `github.com`, **?** if no graph was found and **ERR** if the browser blocked the start. The sequence contains short light flashes and camera shake.

## How it works

The extension reads visible contribution-cell dates, levels, and computed colors from the current `github.com` page. After a cell is clicked, the service worker captures the visible tab and the content script uses a locally bundled Three.js scene to animate the captured page and instanced voxels. The animation uses synthesized Web Audio; it does not fetch sound files.

## Privacy

The extension requests only `activeTab` and `scripting`. It does not make network requests, track activity, store data, or modify a GitHub account. The captured tab image and graph values stay in page memory for the animation and are discarded when it ends. The browser continues to make its normal requests to the site you visit.

## Build

Requires Node.js and npm.

```sh
npm ci
npm run check
npm run build
```

The build is self-contained in `dist/`; it does not load JavaScript from a CDN.

## License

MIT. See [LICENSE](LICENSE).

Started with GitHub Copilot Fusion in the GitHub Copilot app.

Unofficial fan project, not affiliated with GitHub.
