import { createAwakeningAudio, prepareAudio } from "./audio.js";
import { text } from "./i18n.js";
import { NOTICE_ID } from "./update.js";
import { awaken, type ContributionTile } from "./scene.js";

declare global {
  interface Window {
    __graphAwakensArmed?: boolean;
    __graphAwakensActive?: boolean;
  }
}

const CELL_SELECTOR = ".ContributionCalendar-day[data-date][data-level]";

const visibleCells = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>(CELL_SELECTOR)).filter((cell) => {
    const rect = cell.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });

// Uses the pointer position, so tooltips or overlays above a square don't matter.
function cellAt(cells: HTMLElement[], x: number, y: number): HTMLElement | undefined {
  let best: HTMLElement | undefined;
  let bestDistance = 14;
  for (const cell of cells) {
    const rect = cell.getBoundingClientRect();
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      best = cell;
      bestDistance = distance;
    }
  }
  return best;
}

const reportState = (state: "armed" | "missing" | "idle") => {
  void chrome.runtime.sendMessage({ type: "graph-awakens:state", state });
};

if (location.hostname === "github.com" && !window.__graphAwakensArmed && !window.__graphAwakensActive) {
  const cells = visibleCells();

  if (cells.length === 0) {
    reportState("missing");
    window.alert(text("errorNoGraph"));
  } else {
    window.__graphAwakensArmed = true;
    reportState("armed");
    void prepareAudio().catch(() => undefined);

    const onClick = async (event: MouseEvent) => {
      const notice = document.getElementById(NOTICE_ID);
      if (notice && event.composedPath().includes(notice)) return;
      const graphCells = visibleCells();
      const cell = cellAt(graphCells, event.clientX, event.clientY);
      if (!cell) return;

      event.preventDefault();
      event.stopPropagation();
      window.removeEventListener("click", onClick, true);
      window.__graphAwakensArmed = false;
      reportState("idle");

      const tiles: ContributionTile[] = graphCells.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
          level: Number(element.dataset.level ?? 0),
          color: getComputedStyle(element).backgroundColor,
        };
      });
      const selectedIndex = graphCells.indexOf(cell);
      let audio: ReturnType<typeof createAwakeningAudio> = null;
      try {
        audio = createAwakeningAudio();
        audio?.tick();
      } catch {
        audio = null;
      }

      try {
        if (notice) {
          // Take the update notice out of the picture before the page is captured.
          notice.remove();
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        const response = (await chrome.runtime.sendMessage({
          type: "graph-awakens:capture",
        })) as { dataUrl?: string; error?: string } | undefined;
        if (!response?.dataUrl) {
          throw new Error(response?.error ?? text("errorCapture"));
        }
        window.__graphAwakensActive = true;
        awaken(response.dataUrl, tiles, selectedIndex, audio, () => {
          window.__graphAwakensActive = false;
        });
      } catch (error) {
        audio?.stop();
        window.alert(
          `${text("errorStart")} ${
            error instanceof Error ? error.message : text("errorCapture")
          }`,
        );
      }
    };

    window.addEventListener("click", onClick, true);
  }
}
