export async function adminApi<T>(
  section: string,
  token: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch("/api/admin/console/" + section, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      "X-Campus-Admin-Session": token,
      "X-CampusEvent-CSRF": "same-origin",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok)
    throw Error((await response.json()).error?.message || "Request failed.");
  return response.json();
}
