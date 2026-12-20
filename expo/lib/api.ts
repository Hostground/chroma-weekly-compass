// Talks to the PHP installation. Requests carry the app's own key in a header; no cookies are used.

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const NEEDS_UPDATE = "Deze server ondersteunt de app nog niet. Installeer Werkplanning 1.10.36 of nieuwer.";
export const NO_CONNECTION = "Geen verbinding met de server. Controleer je internet en het serveradres.";

type Options = { method?: "GET" | "POST"; body?: unknown; query?: Record<string, string> };

export async function request<T>(server: string, token: string | null, action: string, options: Options = {}): Promise<T> {
  const query = Object.entries(options.query ?? {})
    .map(([k, v]) => `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("");
  const headers: Record<string, string> = { "X-App-Client": "werkplanning-app" };
  if (token) headers["X-App-Token"] = token;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  let res: Response;
  try {
    res = await fetch(`${server}/?api=${encodeURIComponent(action)}${query}`, {
      method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: "omit",
    });
  } catch {
    throw new ApiError(NO_CONNECTION, 0);
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    throw new ApiError(NEEDS_UPDATE, -1);
  }
  if (!res.ok) {
    // Older installations answer the app's sign-in with their security check or "unknown action".
    if (action === "app-login" && (res.status === 419 || res.status === 404)) throw new ApiError(NEEDS_UPDATE, -1);
    const message = data && typeof data === "object" && "error" in data ? String((data as { error: unknown }).error) : "";
    throw new ApiError(message || "Er ging iets mis op de server.", res.status);
  }
  return data as T;
}
