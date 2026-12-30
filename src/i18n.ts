const FALLBACK = {
  errorNoGraph: "The Graph Awakens couldn't find a contribution graph on this page.",
  errorStart: "The Graph Awakens couldn't start:",
  errorCapture: "The visible page could not be captured.",
  errorWebgl: "The WebGL scene could not be initialized.",
  errorDecode: "The Graph Awakens couldn't decode the captured page image.",
  updateTitle: "The Graph Awakens: new version",
  updateHelp: "Windows: double-click update.cmd in the extension's folder. Otherwise: download the ZIP and unpack it over the folder. Then reload any page and the new version is active.",
  updateDownload: "Download",
  updateLater: "Later",
  actionTitle: "Awaken this contribution graph",
  filesTitle: "The Graph Awakens can't find its files",
  filesHelp: "The extension's folder was moved, renamed or deleted. Put it back, or download the ZIP, unpack it to a permanent place and load that folder on the extensions page.",
} as const;

/** Text in the browser's language; English if the message is unavailable. */
export const text = (key: keyof typeof FALLBACK): string =>
  globalThis.chrome?.i18n?.getMessage(key) || FALLBACK[key];
