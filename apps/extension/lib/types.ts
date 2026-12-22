import type {
  ExtensionDomainDto,
  ExtensionTagDto,
  ExtensionWorkspaceSummaryDto,
  Link,
} from "@sjr-short/shared";

export type ExtensionThemeMode = "system" | "light" | "dark";

export interface WorkspaceConnection {
  apiKey: string;
  keyId: number;
  keyPrefix: string;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
  userEmail: string;
  defaultDomainId: number | null;
  connectedAt: string;
  expired?: boolean;
}

export interface ExtensionSettings {
  autoCopy: boolean;
  showNotifications: boolean;
  theme: ExtensionThemeMode;
  defaultDomainByWorkspace: Record<string, string | null>;
}

export interface ExtensionStorageState {
  activeWorkspaceId: string | null;
  connections: Record<string, WorkspaceConnection>;
  knownWorkspaces: ExtensionWorkspaceSummaryDto[];
  recentLinksByWorkspace: Record<string, Link[]>;
  domainsByWorkspace: Record<string, ExtensionDomainDto[]>;
  tagsByWorkspace: Record<string, ExtensionTagDto[]>;
  settings: ExtensionSettings;
  lastQuickShortened?: {
    shortUrl: string;
    longUrl: string;
    createdAt: string;
  } | null;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  autoCopy: true,
  showNotifications: true,
  theme: "system",
  defaultDomainByWorkspace: {},
};

export const DEFAULT_STORAGE_STATE: ExtensionStorageState = {
  activeWorkspaceId: null,
  connections: {},
  knownWorkspaces: [],
  recentLinksByWorkspace: {},
  domainsByWorkspace: {},
  tagsByWorkspace: {},
  settings: DEFAULT_EXTENSION_SETTINGS,
  lastQuickShortened: null,
};

export type BackgroundRequest =
  | { type: "START_AUTH_HANDOFF"; workspaceSlug?: string }
  | { type: "SIGN_OUT_WORKSPACE"; workspaceId: string }
  | { type: "FLASH_SUCCESS_BADGE" };

export type BackgroundResponse =
  | { ok: true; connection?: WorkspaceConnection }
  | { ok: false; code: string; message: string };

