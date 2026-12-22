import type {
  ExtensionDomainDto,
  ExtensionTagDto,
  ExtensionWorkspaceSummaryDto,
  Link,
} from "@sjr-short/shared";
import {
  DEFAULT_EXTENSION_SETTINGS,
  DEFAULT_STORAGE_STATE,
  type ExtensionSettings,
  type ExtensionStorageState,
  type WorkspaceConnection,
} from "./types";

const STORAGE_KEY = "sjr_short_extension_state_v1";

export interface LocalStorageAdapter {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

function getBrowserLocalStorage(): LocalStorageAdapter {
  const extGlobal = globalThis as unknown as {
    browser?: { storage?: { local?: LocalStorageAdapter } };
    chrome?: { storage?: { local?: LocalStorageAdapter } };
  };
  const local = extGlobal.browser?.storage?.local ?? extGlobal.chrome?.storage?.local;
  if (!local) {
    throw new Error("Extension local storage API is unavailable.");
  }
  return local;
}

export class ExtensionStorage {
  private readonly adapter: LocalStorageAdapter;

  constructor(adapter?: LocalStorageAdapter) {
    this.adapter = adapter ?? getBrowserLocalStorage();
  }

  async getState(): Promise<ExtensionStorageState> {
    const raw = await this.adapter.get(STORAGE_KEY);
    const saved = raw?.[STORAGE_KEY] as Partial<ExtensionStorageState> | undefined;
    if (!saved || typeof saved !== "object") {
      return structuredClone(DEFAULT_STORAGE_STATE);
    }

    return {
      activeWorkspaceId: saved.activeWorkspaceId ?? null,
      connections: saved.connections ?? {},
      knownWorkspaces: Array.isArray(saved.knownWorkspaces)
        ? saved.knownWorkspaces
        : [],
      recentLinksByWorkspace: saved.recentLinksByWorkspace ?? {},
      domainsByWorkspace: saved.domainsByWorkspace ?? {},
      tagsByWorkspace: saved.tagsByWorkspace ?? {},
      settings: {
        ...DEFAULT_EXTENSION_SETTINGS,
        ...(saved.settings ?? {}),
        defaultDomainByWorkspace: {
          ...(saved.settings?.defaultDomainByWorkspace ?? {}),
        },
      },
      lastQuickShortened: saved.lastQuickShortened ?? null,
    };
  }

  private async saveState(state: ExtensionStorageState): Promise<void> {
    await this.adapter.set({ [STORAGE_KEY]: state });
  }

  async getActiveConnection(): Promise<WorkspaceConnection | null> {
    const state = await this.getState();
    if (state.activeWorkspaceId && state.connections[state.activeWorkspaceId]) {
      return state.connections[state.activeWorkspaceId]!;
    }
    const first = Object.values(state.connections)[0] ?? null;
    return first;
  }

  async saveConnection(conn: WorkspaceConnection): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const next: ExtensionStorageState = {
      ...state,
      activeWorkspaceId: conn.workspaceId,
      connections: {
        ...state.connections,
        [conn.workspaceId]: { ...conn, expired: false },
      },
    };
    await this.saveState(next);
    return next;
  }

  async setActiveWorkspace(workspaceId: string): Promise<ExtensionStorageState> {
    const state = await this.getState();
    if (!state.connections[workspaceId]) {
      return state;
    }
    const next: ExtensionStorageState = {
      ...state,
      activeWorkspaceId: workspaceId,
    };
    await this.saveState(next);
    return next;
  }

  async markConnectionExpired(workspaceId: string): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const existing = state.connections[workspaceId];
    if (!existing) return state;
    const next: ExtensionStorageState = {
      ...state,
      connections: {
        ...state.connections,
        [workspaceId]: { ...existing, expired: true },
      },
    };
    await this.saveState(next);
    return next;
  }

  async removeConnection(workspaceId: string): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const nextConnections = { ...state.connections };
    delete nextConnections[workspaceId];

    const nextRecent = { ...state.recentLinksByWorkspace };
    delete nextRecent[workspaceId];

    const nextDomains = { ...state.domainsByWorkspace };
    delete nextDomains[workspaceId];

    const nextTags = { ...state.tagsByWorkspace };
    delete nextTags[workspaceId];

    const remainingIds = Object.keys(nextConnections);
    const nextActive =
      state.activeWorkspaceId === workspaceId
        ? (remainingIds[0] ?? null)
        : state.activeWorkspaceId;

    const next: ExtensionStorageState = {
      ...state,
      activeWorkspaceId: nextActive,
      connections: nextConnections,
      recentLinksByWorkspace: nextRecent,
      domainsByWorkspace: nextDomains,
      tagsByWorkspace: nextTags,
      knownWorkspaces: remainingIds.length === 0 ? [] : state.knownWorkspaces,
    };
    await this.saveState(next);
    return next;
  }

  async cacheRecentLinks(
    workspaceId: string,
    links: Link[],
  ): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const trimmed = links.slice(0, 10);
    const next: ExtensionStorageState = {
      ...state,
      recentLinksByWorkspace: {
        ...state.recentLinksByWorkspace,
        [workspaceId]: trimmed,
      },
    };
    await this.saveState(next);
    return next;
  }

  async prependRecentLink(
    workspaceId: string,
    link: Link,
  ): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const existing = state.recentLinksByWorkspace[workspaceId] ?? [];
    const deduped = [link, ...existing.filter((item) => item.id !== link.id)].slice(
      0,
      10,
    );
    const next: ExtensionStorageState = {
      ...state,
      recentLinksByWorkspace: {
        ...state.recentLinksByWorkspace,
        [workspaceId]: deduped,
      },
      lastQuickShortened: {
        shortUrl: link.short_url,
        longUrl: link.long_url,
        createdAt: new Date().toISOString(),
      },
    };
    await this.saveState(next);
    return next;
  }

  async cacheWorkspaceMetadata(params: {
    workspaceId: string;
    workspaces: ExtensionWorkspaceSummaryDto[];
    domains: ExtensionDomainDto[];
    tags?: ExtensionTagDto[];
  }): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const next: ExtensionStorageState = {
      ...state,
      knownWorkspaces: params.workspaces,
      domainsByWorkspace: {
        ...state.domainsByWorkspace,
        [params.workspaceId]: params.domains,
      },
      tagsByWorkspace: params.tags
        ? {
            ...state.tagsByWorkspace,
            [params.workspaceId]: params.tags,
          }
        : state.tagsByWorkspace,
    };
    await this.saveState(next);
    return next;
  }

  async updateSettings(
    patch: Partial<ExtensionSettings>,
  ): Promise<ExtensionStorageState> {
    const state = await this.getState();
    const next: ExtensionStorageState = {
      ...state,
      settings: {
        ...state.settings,
        ...patch,
        defaultDomainByWorkspace: {
          ...state.settings.defaultDomainByWorkspace,
          ...(patch.defaultDomainByWorkspace ?? {}),
        },
      },
    };
    await this.saveState(next);
    return next;
  }

  async setWorkspaceDefaultDomain(
    workspaceId: string,
    hostname: string | null,
  ): Promise<ExtensionStorageState> {
    const state = await this.getState();
    return this.updateSettings({
      defaultDomainByWorkspace: {
        ...state.settings.defaultDomainByWorkspace,
        [workspaceId]: hostname,
      },
    });
  }
}

export function createInMemoryStorageAdapter(): LocalStorageAdapter {
  const store = new Map<string, unknown>();
  return {
    async get(key: string) {
      return { [key]: store.get(key) };
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, structuredClone(v));
      }
    },
    async remove(key: string) {
      store.delete(key);
    },
  };
}

