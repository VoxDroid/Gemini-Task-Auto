/**
 * Cross-browser WebExtension API resolver.
 *
 * Prefers the Promise-native `browser` namespace on Firefox and Safari,
 * and falls back to the MV3 Promise-native `chrome` namespace on Chrome,
 * Edge, and Brave.
 */
export function getExtensionApi(): typeof chrome {
  const scope = globalThis as unknown as {
    browser?: typeof chrome;
    chrome?: typeof chrome;
  };
  if (scope.browser && scope.browser.runtime) {
    return scope.browser;
  }
  return scope.chrome as typeof chrome;
}

export function hasExtensionRuntime(): boolean {
  const api = getExtensionApi();
  return Boolean(api && api.runtime && api.storage);
}
