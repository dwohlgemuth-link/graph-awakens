import { text } from "./i18n.js";

const REPOSITORY = "dwohlgemuth-link/graph-awakens";
export const NOTICE_ID = "graph-awakens-update";

const isNewer = (candidate: string, current: string): boolean => {
  const a = candidate.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
};

/** The newest version on GitHub if it is newer than this one, otherwise null. */
async function findUpdate(): Promise<string | null> {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;
  const tag = String(((await response.json()) as { tag_name?: unknown }).tag_name);
  const version = /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1];
  return version && isNewer(version, chrome.runtime.getManifest().version) ? version : null;
}

/** Runs inside the page, so it must not use anything from outside. */
function showNotice(id: string, title: string, help: string, download: string, dismiss: string, url: string): void {
  const page = window as Window & { __graphAwakensActive?: boolean };
  if (page.__graphAwakensActive || document.getElementById(id)) return;
  const host = document.createElement("div");
  host.id = id;
  host.style.cssText = "all:initial;position:fixed;right:20px;bottom:20px;z-index:2147483646";
  const root = host.attachShadow({ mode: "closed" });
  const box = document.createElement("div");
  box.setAttribute("role", "status");
  box.style.cssText =
    "box-sizing:border-box;width:320px;max-width:calc(100vw - 40px);padding:16px;border:1px solid #2ea043;border-radius:12px;background:#0d1117;color:#f0f6fc;font:14px/1.5 system-ui,sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.5)";
  const heading = document.createElement("strong");
  heading.textContent = title;
  const description = document.createElement("p");
  description.textContent = help;
  description.style.cssText = "margin:4px 0 12px;color:#b1bac4;font-size:13px";
  const style = "display:inline-block;margin-right:8px;padding:7px 14px;border-radius:7px;font:600 13px/1.4 system-ui,sans-serif;cursor:pointer;text-decoration:none;";
  const link = document.createElement("a");
  link.href = url;
  link.textContent = download;
  link.style.cssText = `${style}border:1px solid #39d353;background:#39d353;color:#000`;
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = dismiss;
  close.style.cssText = `${style}border:1px solid #3d444d;background:#21262d;color:#f0f6fc`;
  close.addEventListener("click", () => host.remove());
  box.append(heading, description, link, close);
  root.append(box);
  document.documentElement.append(host);
}

/** Asks GitHub once per click on the icon. Without a connection simply nothing happens. */
export async function offerUpdate(tabId: number): Promise<void> {
  try {
    const version = await findUpdate();
    if (!version) return;
    await chrome.scripting.executeScript({
      target: { tabId },
      func: showNotice,
      args: [
        NOTICE_ID,
        `${text("updateTitle")} ${version}`,
        text("updateHelp"),
        text("updateDownload"),
        text("updateLater"),
        `https://github.com/${REPOSITORY}/releases/download/v${version}/graph-awakens.zip`,
      ],
    });
  } catch {
    // Offline or rate-limited: the show matters more than the update.
  }
}
