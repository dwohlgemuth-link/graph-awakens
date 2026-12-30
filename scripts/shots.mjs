import { chromium } from "playwright-core";
import { readFile, mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const demoPath = path.join(root, "demo", "index.html");
const bundlePath = path.join(root, "dist", "content.js");
const extensionPath = path.join(root, "dist");
const screenshotRoot = path.join(root, "screenshots");
const profilePath = path.join(root, ".playwright-profile");
const browserPath = process.env.CHROME_PATH;
const width = 1920;
const height = 1080;
const allDensityModes = ["full", "normal", "sparse"];
const finalTimes = [0, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5, 8.5, 10, 11.3, 13];

function option(name, fallback) {
  const prefix = `--${name}=`;
  const value = process.argv.find((argument) => argument.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
}

const round = option("round", "final");
const requestedDensity = option("density", "");
const densityModes = requestedDensity ? [requestedDensity] : allDensityModes;
const captureComposite = option("composite", "0") === "1";
if (densityModes.some((density) => !allDensityModes.includes(density))) {
  throw new Error("--density must be full, normal, or sparse.");
}
const requestedTimes = option("times", "");
const times = requestedTimes
  ? requestedTimes.split(",").map((value) => Number(value))
  : finalTimes;
if (times.some((time) => !Number.isFinite(time) || time < 0)) {
  throw new Error("--times must be a comma-separated list of non-negative seconds.");
}

const demoHtml = await readFile(demoPath, "utf8");
const contentBundle = await readFile(bundlePath, "utf8");
await mkdir(path.join(screenshotRoot, round), { recursive: true });
await rm(profilePath, { recursive: true, force: true });

let context;
const report = {
  round,
  viewport: { width, height, deviceScaleFactor: 1 },
  extensionLoaded: false,
  captures: [],
  pageErrors: [],
};

try {
  context = await chromium.launchPersistentContext(profilePath, {
    channel: "chromium",
    ...(browserPath ? { executablePath: browserPath } : {}),
    headless: false,
    viewport: { width, height },
    deviceScaleFactor: 1,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });

  const browser = context.browser();
  if (!browser) throw new Error("The persistent browser did not expose a CDP connection.");
  const browserCdp = await browser.newBrowserCDPSession();
  await browserCdp.send("Target.setDiscoverTargets", { discover: true });
  const serviceWorkerDeadline = Date.now() + 15000;
  let extensionWorker;
  let discoveredTargets = [];
  while (Date.now() < serviceWorkerDeadline) {
    const { targetInfos } = await browserCdp.send("Target.getTargets");
    discoveredTargets = targetInfos;
    extensionWorker = targetInfos.find(
      (target) =>
        target.type === "service_worker" &&
        target.url.startsWith("chrome-extension://") &&
        target.url.endsWith("/background.js"),
    );
    if (extensionWorker) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (!extensionWorker) {
    const diagnosticsPage = await context.newPage();
    await diagnosticsPage.goto("chrome://extensions-internals").catch(() => undefined);
    const extensionDiagnostics = await diagnosticsPage.locator("body").innerText().catch(() => "");
    const graphEntryIndex = extensionDiagnostics.indexOf("The Graph Awakens");
    const graphEntry = graphEntryIndex < 0
      ? "not present in chrome://extensions-internals"
      : extensionDiagnostics.slice(Math.max(0, graphEntryIndex - 180), graphEntryIndex + 700);
    throw new Error(
      `The MV3 extension service worker did not start. Targets: ${JSON.stringify(
        discoveredTargets.map(({ type, url }) => ({ type, url })),
      )}. Registry entry: ${graphEntry}.`,
    );
  }

  const extensionManifest = JSON.parse(
    await readFile(path.join(extensionPath, "manifest.json"), "utf8"),
  );
  if (extensionManifest.manifest_version !== 3 || extensionManifest.permissions.join(",") !== "activeTab,scripting") {
    throw new Error(`Unexpected extension manifest: ${JSON.stringify(extensionManifest)}`);
  }
  report.extensionLoaded = true;
  report.extensionId = new URL(extensionWorker.url).hostname;

  await context.route("https://github.com/demo", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: demoHtml,
    });
  });

  for (const density of densityModes) {
    const page = await context.newPage();
    page.on("pageerror", (error) => report.pageErrors.push(`${density}: ${error.message}`));
    await page.goto("https://github.com/demo", { waitUntil: "domcontentloaded" });
    await page.locator(`button[data-density="${density}"]`).click();

    const baseline = await page.screenshot({ type: "png", animations: "disabled" });
    const baselineDataUrl = `data:image/png;base64,${baseline.toString("base64")}`;
    await writeFile(path.join(screenshotRoot, round, `${density}-page.png`), baseline);

    await page.exposeFunction("__captureVisibleTabAsDataUrl", async () => {
      const capture = await page.screenshot({ type: "png", animations: "disabled" });
      return `data:image/png;base64,${capture.toString("base64")}`;
    });
    await page.evaluate(() => {
      const queue = [];
      const cancelled = new Set();
      const frameMs = 1000 / 60;
      let now = 0;
      let frame = 0;
      let nextId = 1;
      Object.defineProperty(performance, "now", {
        configurable: true,
        value: () => now,
      });
      window.requestAnimationFrame = (callback) => {
        const id = nextId++;
        queue.push({ id, callback });
        return id;
      };
      window.cancelAnimationFrame = (id) => cancelled.add(id);
      const originalGetContext = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, attributes) {
        if (typeof type === "string" && type.startsWith("webgl")) {
          return originalGetContext.call(this, type, {
            ...(attributes ?? {}),
            preserveDrawingBuffer: true,
          });
        }
        return originalGetContext.call(this, type, attributes);
      };
      window.__manualClock = {
        get pending() {
          return queue.length;
        },
        get elapsed() {
          return Math.max(0, (frame - 1) * frameMs / 1000);
        },
        step(count = 1) {
          for (let index = 0; index < count; index += 1) {
            frame += 1;
            now = frame * frameMs;
            const callbacks = queue.splice(0, queue.length);
            for (const item of callbacks) {
              if (!cancelled.delete(item.id)) item.callback(now);
            }
          }
        },
      };

      const chromeApi = window.chrome ?? {};
      chromeApi.runtime ??= {};
      chromeApi.runtime.sendMessage = async () => ({
        dataUrl: await window.__captureVisibleTabAsDataUrl(),
      });
      Object.defineProperty(window, "chrome", {
        configurable: true,
        value: chromeApi,
      });
    });

    await page.addScriptTag({ path: bundlePath });
    await page.locator("td.ContributionCalendar-day[data-date][data-level]").nth(185).click();
    await page.waitForFunction(() => window.__graphAwakensActive === true, null, {
      polling: 50,
      timeout: 10000,
    });
    await page.waitForFunction(() => window.__manualClock?.pending > 0, null, {
      polling: 50,
      timeout: 10000,
    });
    await page.evaluate(() => window.__manualClock.step(1));

    for (const time of times) {
      const targetFrame = Math.round(time * 60);
      const elapsedFrames = Math.round(
        await page.evaluate(() => window.__manualClock.elapsed * 60),
      );
      for (let remaining = targetFrame - elapsedFrames; remaining > 0;) {
        const batch = Math.min(30, remaining);
        await page.evaluate(
          (count) => window.__manualClock.step(count),
          batch,
        );
        remaining -= batch;
      }
      const image = await page.evaluate(() => {
        const canvas = document.querySelector("canvas[aria-hidden='true']");
        if (!(canvas instanceof HTMLCanvasElement)) {
          throw new Error("The WebGL overlay canvas was not created.");
        }
        return canvas.toDataURL("image/png");
      });
      const debugState = await page.evaluate(
        () => {
          const canvas = document.querySelector("canvas[aria-hidden='true']");
          const gl =
            canvas instanceof HTMLCanvasElement
              ? canvas.getContext("webgl2") ?? canvas.getContext("webgl")
              : null;
          return {
            scene: window.__graphAwakensInspect?.() ?? null,
            webgl: gl?.getContextAttributes() ?? null,
          };
        },
      );
      const imageBuffer = Buffer.from(image.slice("data:image/png;base64,".length), "base64");
      const timeLabel = time.toFixed(1).replace(".", "-");
      await writeFile(path.join(screenshotRoot, round, `${density}-${timeLabel}s.png`), imageBuffer);
      if (captureComposite) {
        await page.screenshot({
          path: path.join(screenshotRoot, round, `${density}-${timeLabel}s-composite.png`),
          type: "png",
          animations: "disabled",
        });
      }

      let pixelDiff;
      if (time === 0) {
        pixelDiff = await page.evaluate(async (sourceDataUrl) => {
          const source = await createImageBitmap(await (await fetch(sourceDataUrl)).blob());
          const rendered = document.querySelector("canvas[aria-hidden='true']");
          if (!(rendered instanceof HTMLCanvasElement)) throw new Error("Missing WebGL canvas.");
          const comparison = document.createElement("canvas");
          comparison.width = rendered.width;
          comparison.height = rendered.height;
          const context = comparison.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("Could not compare the baseline pixels.");
          context.drawImage(source, 0, 0, comparison.width, comparison.height);
          const expected = context.getImageData(0, 0, comparison.width, comparison.height).data;
          context.clearRect(0, 0, comparison.width, comparison.height);
          context.drawImage(rendered, 0, 0, comparison.width, comparison.height);
          const actual = context.getImageData(0, 0, comparison.width, comparison.height).data;
          let different = 0;
          let totalError = 0;
          for (let index = 0; index < expected.length; index += 4) {
            const delta =
              Math.abs(expected[index] - actual[index]) +
              Math.abs(expected[index + 1] - actual[index + 1]) +
              Math.abs(expected[index + 2] - actual[index + 2]);
            totalError += delta;
            if (delta > 12) different += 1;
          }
          const pixels = expected.length / 4;
          return {
            differentPixelPercent: (different / pixels) * 100,
            meanRgbError: totalError / (pixels * 3),
          };
        }, baselineDataUrl);
      }

      const capture = { density, seconds: time, file: `${density}-${timeLabel}s.png` };
      if (debugState) capture.debugState = debugState;
      if (captureComposite) capture.composite = `${density}-${timeLabel}s-composite.png`;
      if (pixelDiff) capture.transitionPixelDiff = pixelDiff;
      report.captures.push(capture);
      console.log(
        `${density} ${time.toFixed(1)}s → ${path.join("screenshots", round, capture.file)}` +
          (pixelDiff
            ? ` (0s diff ${pixelDiff.differentPixelPercent.toFixed(3)}%, mean RGB ${pixelDiff.meanRgbError.toFixed(3)})`
            : ""),
      );
    }

    await page.close();
  }

  if (report.pageErrors.length > 0) {
    throw new Error(`Browser page errors:\n${report.pageErrors.join("\n")}`);
  }

  await writeFile(
    path.join(screenshotRoot, round, "report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  console.log(
    `Loaded MV3 extension ${report.extensionId}; captured ${report.captures.length} frames at 1920×1080.`,
  );
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true });
}
