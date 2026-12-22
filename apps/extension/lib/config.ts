/**
 * Resolves the SJr Short API base URL from build-time env (`VITE_API_BASE_URL`).
 * Never hardcodes a single deployment host in runtime logic.
 */
export function getApiBaseUrl(): string {
  const fromEnv: string | undefined = import.meta.env?.VITE_API_BASE_URL;
  const raw =
    typeof fromEnv === "string" && fromEnv.trim()
      ? fromEnv.trim()
      : "https://sjrshort.com";
  return raw.replace(/\/+$/, "");
}

export function getDashboardUrl(workspaceSlug?: string | null): string {
  const base = getApiBaseUrl();
  if (workspaceSlug) {
    return `${base}/dashboard/w/${encodeURIComponent(workspaceSlug)}`;
  }
  return `${base}/dashboard`;
}

export function getBillingUrl(workspaceSlug?: string | null): string {
  const base = getApiBaseUrl();
  if (workspaceSlug) {
    return `${base}/dashboard/w/${encodeURIComponent(workspaceSlug)}/billing`;
  }
  return `${base}/pricing`;
}

export function getPrivacyUrl(): string {
  return `${getApiBaseUrl()}/privacy`;
}
