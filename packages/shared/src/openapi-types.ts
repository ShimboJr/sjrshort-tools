/* eslint-disable */
/**
 * SJr Short Public REST API v1.0.0 TypeScript types.
 * Kept in sync with the published OpenAPI 3.1 schema at https://sjrshort.com/api/v1/openapi.json.
 */

export type Link = {
  id: number;
  code: string;
  short_url: string;
  long_url: string;
  title: string | null;
  status: "active" | "disabled" | "blocked" | "expired" | "archived";
  tags: Array<string>;
  created_at: string;
  expires_at: string | null;
  click_count: number;
};

export type CreateLinkRequest = {
  url: string;
  alias?: string;
  domain?: string | null;
  title?: string;
  tags?: Array<string>;
  expires_at?: string;
  max_clicks?: number;
};

export type UpdateLinkRequest = {
  url?: string;
  title?: string | null;
  status?: "active" | "disabled" | "archived";
  alias?: string;
  tags?: Array<string>;
};

export type LinkListResponse = {
  data: Array<{
    id: number;
    code: string;
    short_url: string;
    long_url: string;
    title: string | null;
    status: "active" | "disabled" | "blocked" | "expired" | "archived";
    tags: Array<string>;
    created_at: string;
    expires_at: string | null;
    click_count: number;
  }>;
  next_cursor: string | null;
};

export type BulkCreateRequest = {
  items: Array<{
    url: string;
    alias?: string;
    domain?: string | null;
    title?: string;
    tags?: Array<string>;
    expires_at?: string;
    max_clicks?: number;
  }>;
};

export type BulkCreateResponse = {
  data: Array<{
    index: number;
    link: {
      id: number;
      code: string;
      short_url: string;
      long_url: string;
      title: string | null;
      status: "active" | "disabled" | "blocked" | "expired" | "archived";
      tags: Array<string>;
      created_at: string;
      expires_at: string | null;
      click_count: number;
    };
  }>;
  errors: Array<{
    index: number;
    url: string;
    code: string;
    message: string;
  }>;
  summary: {
    total: number;
    succeeded: number;
    failed: number;
  };
};

export type CreateApiKeyRequest = {
  name: string;
  scopes: Array<"links:read" | "links:write" | "stats:read">;
};

export type CreateWebhookRequest = {
  url: string;
  events: Array<"link.created" | "link.clicked.milestone" | "link.blocked">;
};

export type ErrorResponse = {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

export interface ExtensionDomainDto {
  id: number;
  hostname: string;
  status: string;
}

export interface ExtensionTagDto {
  id: number;
  name: string;
  linkCount: number;
  createdAt: string;
}

export interface ExtensionWorkspaceSummaryDto {
  id: string;
  slug: string;
  name: string;
  type: "personal" | "team";
  role: "owner" | "admin" | "editor" | "viewer";
  plan: "free" | "pro" | "business";
  defaultDomainId: number | null;
}

export interface ExtensionMeResponse {
  keyId: number;
  keyPrefix: string;
  scopes: string[];
  user: {
    id: string;
    email: string;
    name: string | null;
  };
  workspace: ExtensionWorkspaceSummaryDto;
  workspaces: ExtensionWorkspaceSummaryDto[];
  domains: ExtensionDomainDto[];
}

export interface ExtensionAuthorizeResponse {
  redirectUrl: string;
  keyId: number;
  keyPrefix: string;
  workspaceId: string;
  workspaceSlug: string;
  workspaceName: string;
}

export interface ApiUpgradeRequiredError {
  error: {
    code: "UPGRADE_REQUIRED";
    message: string;
    feature?: string;
    requiredPlan?: string;
    currentPlan?: string;
    limit?: number;
    current?: number;
  };
}
