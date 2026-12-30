const FALLBACK = {
  errorNoGraph: "The Graph Awakens couldn't find a contribution graph on this page.",
  errorStart: "The Graph Awakens couldn't start:",
  errorCapture: "The visible page could not be captured.",
  errorWebgl: "The WebGL scene could not be initialized.",
  errorDecode: "The Graph Awakens couldn't decode the captured page image.",
  updateTitle: "The Graph Awakens: new version",
  updateHelp: "Unpack the ZIP over your current folder, then press the reload arrow of the extension on the extensions page.",
  updateDownload: "Download",
  updateLater: "Later",
} as const;

/** Text in the browser's language; English if the message is unavailable. */
export const text = (key: keyof typeof FALLBACK): string =>
  globalThis.chrome?.i18n?.getMessage(key) || FALLBACK[key];
