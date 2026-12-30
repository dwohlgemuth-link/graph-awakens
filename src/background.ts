function setBadge(tabId: number, text: string, color: string): void {
  void chrome.action.setBadgeBackgroundColor({ tabId, color });
  void chrome.action.setBadgeText({ tabId, text });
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
  } catch (error) {
    setBadge(tabId, "ERR", "#b62324");
    console.error("Could not arm The Graph Awakens on this tab.", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "graph-awakens:state" && sender.tab?.id !== undefined) {
    if (message.state === "armed") setBadge(sender.tab.id, "ON", "#238636");
    else if (message.state === "missing") setBadge(sender.tab.id, "?", "#b62324");
    else setBadge(sender.tab.id, "", "#238636");
    return;
  }
  if (message?.type !== "graph-awakens:capture") return;

  const senderUrl = sender.tab?.url;
  const windowId = sender.tab?.windowId;
  if (!senderUrl || windowId === undefined) {
    sendResponse({ error: "The active GitHub tab could not be identified." });
    return;
  }

  try {
    if (new URL(senderUrl).hostname !== "github.com") {
      sendResponse({ error: "The Graph Awakens only runs on github.com." });
      return;
    }
  } catch {
    sendResponse({ error: "The active GitHub tab could not be identified." });
    return;
  }

  chrome.tabs.captureVisibleTab(windowId, { format: "png" }, (dataUrl) => {
    const error = chrome.runtime.lastError;
    if (error || !dataUrl) {
      sendResponse({ error: error?.message ?? "The visible tab could not be captured." });
      return;
    }
    sendResponse({ dataUrl });
  });

  return true;
});
