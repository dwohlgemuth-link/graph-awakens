import { text } from "./i18n.js";

const REPOSITORY = "dwohlgemuth-link/graph-awakens";
const DOWNLOAD = `https://github.com/${REPOSITORY}/releases/latest/download/graph-awakens.zip`;
const CHECK_EVERY = 10 * 60 * 1000;
export const NOTICE_ID = "graph-awakens-update";

const running = (): string => chrome.runtime.getManifest().version;

const isNewer = (candidate: string, current: string): boolean => {
  const a = candidate.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
};

/** The version of the files in the extension's folder, or null if the folder is gone. */
async function versionOnDisk(): Promise<string | null> {
  try {
    const response = await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" });
    const version = String(((await response.json()) as { version?: unknown }).version);
    return /^\d+\.\d+\.\d+$/.test(version) ? version : null;
  } catch {
    return null;
  }
}

/** The newest version on GitHub, or null if it can't be found out right now. */
async function newestVersion(): Promise<string | null> {
  try {
    const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return null;
    const tag = String(((await response.json()) as { tag_name?: unknown }).tag_name);
    return /^v(\d+\.\d+\.\d+)$/.exec(tag)?.[1] ?? null;
  } catch {
    // Offline or rate-limited: the show matters more than the update.
    return null;
  }
}

/** Marks the icon on every tab while an update is waiting. */
function markIcon(version: string | null): void {
  void chrome.action.setBadgeBackgroundColor({ color: "#1f6feb" });
  void chrome.action.setBadgeText({ text: version ? "NEW" : "" });
  void chrome.action.setTitle({ title: version ? `${text("updateTitle")} ${version}` : text("actionTitle") });
}

/** Asks GitHub and returns the version to update to, if there is one. */
async function findUpdate(): Promise<string | null> {
  await chrome.storage.session.set({ checkedAt: Date.now() });
  const newest = await newestVersion();
  if (!newest) return null;
  const update = isNewer(newest, (await versionOnDisk()) ?? running()) ? newest : null;
  markIcon(update);
  return update;
}

/** New files in the folder take over by themselves, unless a tab is waiting for its click. */
async function useNewFiles(): Promise<boolean> {
  const version = await versionOnDisk();
  if (!version || version === running()) return false;
  const { reloadedFor } = await chrome.storage.local.get("reloadedFor");
  if (reloadedFor === version) return false;
  for (const tab of await chrome.tabs.query({})) {
    if (tab.id !== undefined && (await chrome.action.getBadgeText({ tabId: tab.id })) === "ON") return false;
  }
  await chrome.storage.local.set({ reloadedFor: version });
  chrome.runtime.reload();
  return true;
}

/** Runs whenever a page has loaded. Without the "tabs" permission it never learns which page. */
export async function checkOnPageLoad(): Promise<void> {
  if (await useNewFiles()) return;
  const { checkedAt } = await chrome.storage.session.get("checkedAt");
  if (typeof checkedAt === "number" && Date.now() - checkedAt < CHECK_EVERY) return;
  await findUpdate();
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

async function notify(tabId: number, title: string, help: string): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: showNotice,
      args: [NOTICE_ID, title, help, text("updateDownload"), text("updateLater"), DOWNLOAD],
    });
  } catch {
    // The page can't show a notice; the icon still does.
  }
}

/** Every click on the icon asks GitHub again. */
export async function offerUpdate(tabId: number): Promise<void> {
  const version = await findUpdate();
  if (version) await notify(tabId, `${text("updateTitle")} ${version}`, text("updateHelp"));
}

/** Explains a start that failed because the extension's folder was moved, renamed or deleted. */
export async function explainMissingFiles(tabId: number): Promise<void> {
  if ((await versionOnDisk()) === null) await notify(tabId, text("filesTitle"), text("filesHelp"));
}
