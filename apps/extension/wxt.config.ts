import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "wxt";

function resolveApiOrigin(): string {
  const raw =
    process.env.VITE_API_BASE_URL?.trim() || "https://sjrshort.com";
  try {
    return new URL(raw).origin;
  } catch {
    return "https://sjrshort.com";
  }
}

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifestVersion: 3,
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: ({ browser }) => {
    const apiOrigin = resolveApiOrigin();

    return {
      name: "__MSG_extName__",
      description: "__MSG_extDescription__",
      default_locale: "en",
      version: "1.0.1",
      // Minimal permissions — every single permission is justified in README.md & RELEASE.md.
      // No <all_urls>, no `tabs` permission, no content scripts injected on every page.
      permissions: [
        "activeTab",
        "contextMenus",
        "storage",
        "clipboardWrite",
        "identity",
      ],
      optional_permissions: ["notifications"],
      host_permissions: [`${apiOrigin}/*`],
      content_security_policy: {
        extension_pages:
          "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';",
      },
      icons: {
        16: "icon/16.png",
        32: "icon/32.png",
        48: "icon/48.png",
        128: "icon/128.png",
      },
      action: {
        default_title: "__MSG_actionTitle__",
        default_icon: {
          16: "icon/16.png",
          32: "icon/32.png",
          48: "icon/48.png",
          128: "icon/128.png",
        },
      },
      commands: {
        "shorten-active-tab": {
          suggested_key: {
            default: "Ctrl+Shift+S",
            mac: "Command+Shift+S",
          },
          description: "__MSG_cmdShortenTab__",
        },
      },
      ...(browser === "firefox"
        ? {
            browser_specific_settings: {
              gecko: {
                id: "extension@sjrshort.com",
                strict_min_version: "121.0",
                // Declares no passive background data collection (Firefox AMO 2025+ requirement)
                data_collection_permissions: {
                  required: ["none"],
                },
              } as Record<string, unknown>,
            },
          }
        : {}),
    };
  },
});
