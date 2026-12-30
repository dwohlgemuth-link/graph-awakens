import { createAwakeningAudio } from "./audio.js";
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
    window.alert("The Graph Awakens couldn't find a contribution graph on this page.");
  } else {
    window.__graphAwakensArmed = true;
    reportState("armed");

    const onClick = async (event: MouseEvent) => {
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
        const response = (await chrome.runtime.sendMessage({
          type: "graph-awakens:capture",
        })) as { dataUrl?: string; error?: string } | undefined;
        if (!response?.dataUrl) {
          throw new Error(response?.error ?? "The visible page could not be captured.");
        }
        window.__graphAwakensActive = true;
        awaken(response.dataUrl, tiles, selectedIndex, audio, () => {
          window.__graphAwakensActive = false;
        });
      } catch (error) {
        audio?.stop();
        window.alert(
          `The Graph Awakens couldn't start: ${
            error instanceof Error ? error.message : "The visible page could not be captured."
          }`,
        );
      }
    };

    window.addEventListener("click", onClick, true);
  }
}
