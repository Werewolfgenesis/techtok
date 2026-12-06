export async function request<T>(sessionId: string, url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${sessionId}`);
  if (options.body) headers.set("Content-Type", "application/json");

  const response = await fetch(url, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || "Възникна проблем. Опитай отново.");
  }
  return response.json();
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : "Възникна проблем. Опитай отново.";
}
