export function previewEnabled(env: Record<string, string | undefined>) {
  const enabled = env.CAMPUS_PREVIEW_IDENTITIES === "1";
  if (
    enabled &&
    (env.NODE_ENV === "production" ||
      env.CAMPUS_DATABASE_PROVIDER === "postgres" ||
      env.CAMPUS_TEST_POSTGRES_URL ||
      env.DATABASE_URL)
  )
    throw Error(
      "Fixture identities require local isolated SQLite and non-production configuration",
    );
  return enabled;
}
export function previewUnavailable(path: string, enabled = false) {
  return !enabled && (path === "/preview-status" || path === "/__preview" || path.startsWith("/__preview/"))
    ? new Response("Not found", { status: 404 })
    : null;
}
