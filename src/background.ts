chrome.action.onClicked.addListener(async (tab) => {
  const tabId = tab.id;
  if (tabId === undefined || !tab.url) return;

  try {
    if (new URL(tab.url).hostname !== "github.com") return;
  } catch {
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  } catch (error) {
    console.error("Could not arm The Graph Awakens on this tab.", error);
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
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
