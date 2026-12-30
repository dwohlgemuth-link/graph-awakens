import { text } from "./i18n.js";
import { checkOnPageLoad, explainMissingFiles, offerUpdate } from "./update.js";

chrome.tabs.onUpdated.addListener((_tabId, change) => {
  if (change.status === "complete") void checkOnPageLoad();
});

/** A badge for one tab; null gives the tab back to the badge that applies everywhere. */
function setBadge(tabId: number, text: string | null, color = "#b62324"): void {
  void chrome.action.setBadgeBackgroundColor({ tabId, color });
  void chrome.action.setBadgeText({ tabId, text: text as string });
}

chrome.action.onClicked.addListener(async (tab) => {
  const tabId = tab.id;
  if (tabId === undefined) return;

  let hostname = "";
  try {
    hostname = new URL(tab.url ?? "").hostname;
  } catch {
    // Handled below: anything that is not github.com shows the "NO" badge.
  }
  if (hostname !== "github.com") {
    setBadge(tabId, "NO", "#b62324");
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
    void offerUpdate(tabId);
  } catch (error) {
    setBadge(tabId, "ERR", "#b62324");
    void explainMissingFiles(tabId);
    console.error("Could not arm The Graph Awakens on this tab.", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "graph-awakens:state" && sender.tab?.id !== undefined) {
    if (message.state === "armed") setBadge(sender.tab.id, "ON", "#238636");
    else if (message.state === "missing") setBadge(sender.tab.id, "?", "#b62324");
    else setBadge(sender.tab.id, null);
    return;
  }
  if (message?.type !== "graph-awakens:capture") return;

  const senderUrl = sender.tab?.url;
  const windowId = sender.tab?.windowId;
  if (!senderUrl || windowId === undefined) {
    sendResponse({ error: text("errorCapture") });
    return;
  }

  try {
    if (new URL(senderUrl).hostname !== "github.com") {
      sendResponse({ error: "The Graph Awakens only runs on github.com." });
      return;
    }
  } catch {
    sendResponse({ error: text("errorCapture") });
    return;
  }

  chrome.tabs.captureVisibleTab(windowId, { format: "png" }, (dataUrl) => {
    const error = chrome.runtime.lastError;
    if (error || !dataUrl) {
      sendResponse({ error: error?.message ?? text("errorCapture") });
      return;
    }
    sendResponse({ dataUrl });
  });

  return true;
});
