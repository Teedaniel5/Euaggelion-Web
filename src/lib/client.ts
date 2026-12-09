export async function api<T = any>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok && body?.error) throw new Error(body.error);
  return body as T;
}

export function post<T = any>(path: string, data?: unknown): Promise<T> {
  return api<T>(path, { method: "POST", body: JSON.stringify(data ?? {}) });
}
