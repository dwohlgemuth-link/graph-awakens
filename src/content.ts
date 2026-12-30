import { createAwakeningAudio } from "./audio.js";
import { awaken, type ContributionTile } from "./scene.js";

declare global {
  interface Window {
    __graphAwakensArmed?: boolean;
    __graphAwakensActive?: boolean;
  }
}

if (location.hostname === "github.com" && !window.__graphAwakensArmed && !window.__graphAwakensActive) {
  const cells = Array.from(
    document.querySelectorAll<HTMLElement>("td.ContributionCalendar-day[data-date][data-level]"),
  );

  if (cells.length === 0) {
    window.alert("The Graph Awakens couldn't find a contribution graph on this page.");
  } else {
    window.__graphAwakensArmed = true;

    const onClick = async (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const cell = target.closest<HTMLElement>(
        "td.ContributionCalendar-day[data-date][data-level]",
      );
      if (!cell) return;

      event.preventDefault();
      event.stopPropagation();
      window.removeEventListener("click", onClick, true);
      window.__graphAwakensArmed = false;

      const graphCells = Array.from(
        document.querySelectorAll<HTMLElement>(
          "td.ContributionCalendar-day[data-date][data-level]",
        ),
      );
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
      const audio = createAwakeningAudio();
      audio?.tick();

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
