// Runs the extension's own scene on the website, without the extension.
// An extension can capture the tab; a page cannot, so the page draws itself into an image.
import { createAwakeningAudio, prepareAudio } from "../src/audio.js";
import { awaken, type ContributionTile } from "../src/scene.js";

const pictures = new Map<string, Promise<string>>();

/** Each picture is read only once; the page asks for them before the first click. */
const toDataUrl = (url: string): Promise<string> => {
  let picture = pictures.get(url);
  if (!picture) {
    picture = readPicture(url);
    pictures.set(url, picture);
    picture.catch(() => pictures.delete(url));
  }
  return picture;
};

const readPicture = async (url: string): Promise<string> => {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

function createPageCanvas() {
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(window.innerWidth * scale);
  canvas.height = Math.round(window.innerHeight * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas");
  context.scale(scale, scale);
  context.fillStyle = getComputedStyle(document.body).backgroundColor;
  context.fillRect(0, 0, window.innerWidth, window.innerHeight);
  return { canvas, context };
}

async function drawPage(): Promise<string> {
  const { innerWidth: width, innerHeight: height, scrollY } = window;
  const page = document.documentElement.cloneNode(true) as HTMLElement;
  page.querySelectorAll("script,dialog,link,meta,title").forEach((element) => element.remove());
  page.querySelectorAll("video").forEach((video) => {
    const poster = document.createElement("img");
    poster.src = video.poster;
    poster.style.width = "100%";
    video.replaceWith(poster);
  });
  await Promise.all(
    Array.from(page.querySelectorAll("img"), async (image) => {
      image.removeAttribute("loading");
      const source = image.getAttribute("src");
      if (source) image.src = await toDataUrl(new URL(source, document.baseURI).href);
    }),
  );
  const background = getComputedStyle(document.body).backgroundColor;
  page.style.cssText = `display:block;position:relative;isolation:isolate;width:${width}px;height:${height}px;overflow:hidden;background:${background}`;
  const body = page.querySelector("body")!;
  body.style.cssText = `position:relative;top:${-scrollY}px;width:${document.documentElement.clientWidth}px;background:none`;
  const header = page.querySelector("header")!;
  header.style.cssText = `position:relative;top:${scrollY}px`;

  const markup = new XMLSerializer().serializeToString(page);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const { canvas, context } = createPageCanvas();
  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL("image/png");
}

/** For browsers that refuse to draw a page: only the background and the squares. */
function drawTiles(tiles: ContributionTile[]): string {
  const { canvas, context } = createPageCanvas();
  for (const tile of tiles) {
    context.fillStyle = tile.color;
    context.fillRect(tile.x, tile.y, tile.width, tile.height);
  }
  return canvas.toDataURL("image/png");
}

// Rendered as soon as the demo is loaded, long before the first click.
void prepareAudio().catch(() => undefined);

const timeout = (milliseconds: number) =>
  new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Timeout")), milliseconds));

export async function start(cells: HTMLElement[], selected: HTMLElement, closeLabel: string): Promise<void> {
  // Created first, while the browser still counts this as part of the click.
  let audio: ReturnType<typeof createAwakeningAudio> = null;
  try {
    audio = createAwakeningAudio();
    audio?.tick();
  } catch {
    audio = null;
  }

  const tiles: ContributionTile[] = cells.map((cell) => {
    const rect = cell.getBoundingClientRect();
    return {
      x: rect.left,
      y: rect.top,
      width: rect.width,
      height: rect.height,
      level: Number(cell.dataset.level ?? 0),
      color: getComputedStyle(cell).backgroundColor,
    };
  });

  let picture: string;
  try {
    picture = await Promise.race([drawPage(), timeout(2500)]);
  } catch {
    picture = drawTiles(tiles);
  }

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "✕";
  close.setAttribute("aria-label", closeLabel);
  close.className = "end-show";
  const end = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
  close.addEventListener("click", end);
  // Touch has no hover, so a dragging finger steers the monster's gaze instead.
  const onTouch = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (touch) window.dispatchEvent(new MouseEvent("mousemove", { clientX: touch.clientX, clientY: touch.clientY }));
  };
  window.addEventListener("touchmove", onTouch, { passive: true });

  await new Promise<void>((resolve) => {
    awaken(picture, tiles, cells.indexOf(selected), audio, () => {
      window.removeEventListener("touchmove", onTouch);
      close.remove();
      resolve();
    });
    const canvas = document.querySelector<HTMLCanvasElement>("html > canvas");
    if (canvas) canvas.style.touchAction = "none";
    document.documentElement.append(close);
  });
}
