/** Temporary review entry. Set to null to restore shared Home at the bare URL. */
export const REVIEW_ENTRY_PATH: string | null = "/demo/start";
export function reviewEntryLocation(url: URL, method: string): string | null {
  return REVIEW_ENTRY_PATH &&
    url.pathname === "/" &&
    (method === "GET" || method === "HEAD")
    ? REVIEW_ENTRY_PATH + url.search
    : null;
}
