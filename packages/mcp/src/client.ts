import {
  HttpSjrApiClient as BaseHttpSjrApiClient,
  type HttpSjrApiClientOptions as BaseHttpSjrApiClientOptions,
} from "@sjrshort/api-client";
import { CLIENT_HEADER, USER_AGENT } from "./version.js";

export {
  isSjrApiError,
  mapHttpErrorToUserMessage,
  SjrApiError,
  type BulkCreateItemInput,
  type BulkCreateResponse,
  type DeleteLinkResponse,
  type DomainItem,
  type DryRunRequestPreview,
  type LinkListResponse,
  type MeResponse,
  type PublicLink,
  type QrCodeRecord,
  type QrCodesListResponse,
  type SjrApiClient,
  type SjrApiErrorKind,
  type TagItem,
} from "@sjrshort/api-client";

export type HttpSjrApiClientOptions = BaseHttpSjrApiClientOptions;

/**
 * MCP-branded wrapper around `@sjrshort/api-client` that preserves the exact
 * `User-Agent: sjrshort-mcp/<version>` and `X-SJR-Client: mcp/<version>` headers.
 */
export class HttpSjrApiClient extends BaseHttpSjrApiClient {
  constructor(options: HttpSjrApiClientOptions) {
    super({
      ...options,
      userAgent: options.userAgent ?? USER_AGENT,
      clientHeader: options.clientHeader ?? CLIENT_HEADER,
    });
  }
}
