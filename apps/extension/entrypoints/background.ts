import { defineBackground } from "wxt/utils/define-background";
import { browser } from "wxt/browser";
import { ExtensionApiClient } from "../lib/api";
import {
  CONTEXT_MENU_IDS,
  handleContextMenuClick,
  handleQuickShortenUrl,
  runExtensionAuthHandoff,
  type BrowserActionEffects,
} from "../lib/context-handlers";
import { t } from "../lib/i18n";
import { ExtensionStorage } from "../lib/storage";
import type { BackgroundRequest, BackgroundResponse } from "../lib/types";

const storage = new ExtensionStorage();

let badgeTimer: ReturnType<typeof setTimeout> | null = null;

async function flashBadge(
  text: string,
  color: string,
  durationMs = 2000,
): Promise<void> {
  try {
    if (badgeTimer) {
      clearTimeout(badgeTimer);
      badgeTimer = null;
    }
    await browser.action.setBadgeBackgroundColor({ color });
    await browser.action.setBadgeText({ text });
    badgeTimer = setTimeout(() => {
      void browser.action.setBadgeText({ text: "" }).catch(() => {});
      badgeTimer = null;
    }, durationMs);
  } catch {
    // Ignore badge errors in headless/unsupported contexts
  }
}

async function copyInBackground(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // MV3 service workers in Chromium do not expose DOM clipboard without offscreen
  }
  return false;
}

async function showOptionalNotification(
  title: string,
  message: string,
): Promise<void> {
  try {
    const hasPerm = await browser.permissions.contains({
      permissions: ["notifications"],
    });
    if (!hasPerm || !browser.notifications) return;
    await browser.notifications.create({
      type: "basic",
      iconUrl: browser.runtime.getURL("/icon/128.png"),
      title,
      message,
    });
  } catch {
    // Badge flash acts as graceful fallback
  }
}

const effects: BrowserActionEffects = {
  copyToClipboard: copyInBackground,
  flashBadge,
  notify: showOptionalNotification,
};

function registerContextMenus(): void {
  if (!browser.contextMenus) return;
  void browser.contextMenus
    .removeAll()
    .then(() => {
      browser.contextMenus.create({
        id: CONTEXT_MENU_IDS.shortenLink,
        title: t("menuShortenLink"),
        contexts: ["link"],
      });
      browser.contextMenus.create({
        id: CONTEXT_MENU_IDS.shortenPage,
        title: t("menuShortenPage"),
        contexts: ["page"],
      });
      browser.contextMenus.create({
        id: CONTEXT_MENU_IDS.shortenSelection,
        title: t("menuShortenSelection"),
        contexts: ["selection"],
      });
    })
    .catch(() => {});
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    registerContextMenus();
  });

  if (browser.runtime.onStartup) {
    browser.runtime.onStartup.addListener(() => {
      registerContextMenus();
    });
  }

  browser.contextMenus?.onClicked.addListener((info, tab) => {
    void handleContextMenuClick({
      info: {
        menuItemId: info.menuItemId,
        linkUrl: info.linkUrl,
        pageUrl: info.pageUrl,
        selectionText: info.selectionText,
      },
      tab: tab ? { url: tab.url, title: tab.title } : undefined,
      storage,
      effects,
    });
  });

  browser.commands?.onCommand.addListener((command) => {
    if (command !== "shorten-active-tab") return;
    void (async () => {
      try {
        const [activeTab] = await browser.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (!activeTab?.url) return;
        await handleQuickShortenUrl({
          rawUrl: activeTab.url,
          title: activeTab.title,
          storage,
          effects,
        });
      } catch {
        await flashBadge("!", "#EF4444", 2500);
      }
    })();
  });

  browser.runtime.onMessage.addListener(
    (
      message: BackgroundRequest,
      _sender,
      sendResponse: (response: BackgroundResponse) => void,
    ) => {
      if (!message || typeof message !== "object" || !("type" in message)) {
        return false;
      }

      if (message.type === "FLASH_SUCCESS_BADGE") {
        void flashBadge("✓", "#10B981", 2000).then(() =>
          sendResponse({ ok: true }),
        );
        return true;
      }

      if (message.type === "START_AUTH_HANDOFF") {
        void runExtensionAuthHandoff({
          identity: {
            getRedirectURL: (path) => browser.identity.getRedirectURL(path),
            launchWebAuthFlow: (details) =>
              browser.identity.launchWebAuthFlow(details),
          },
          storage,
          workspaceSlug: message.workspaceSlug,
        }).then((res) => sendResponse(res));
        return true;
      }

      if (message.type === "SIGN_OUT_WORKSPACE") {
        void (async () => {
          const state = await storage.getState();
          const conn = state.connections[message.workspaceId];
          if (conn && !conn.expired) {
            try {
              const api = new ExtensionApiClient({ apiKey: conn.apiKey });
              await api.revokeKey(conn.keyId);
            } catch {
              // Still remove local credentials even if key was already revoked remotely
            }
          }
          await storage.removeConnection(message.workspaceId);
          sendResponse({ ok: true });
        })();
        return true;
      }

      return false;
    },
  );
});

