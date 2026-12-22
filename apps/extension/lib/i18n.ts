import enMessages from "../public/_locales/en/messages.json";

type MessageKey = keyof typeof enMessages;

/**
 * Resolves localized strings via WebExtension `i18n.getMessage` with safe fallback
 * to the bundled English catalog in tests or non-extension previews.
 */
export function t(key: MessageKey, substitutions?: string | string[]): string {
  try {
    const api =
      (globalThis as { chrome?: { i18n?: { getMessage?: (k: string, s?: string | string[]) => string } } })
        .chrome?.i18n;
    if (api?.getMessage) {
      const resolved = api.getMessage(key, substitutions);
      if (resolved) return resolved;
    }
  } catch {
    // Fallback to static English strings
  }
  return enMessages[key]?.message ?? key;
}

