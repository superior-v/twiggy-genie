// Browser-side helper for calling our own REST API from pages.

export type Profile = {
  id: string;
  name: string;
  email: string | null;
  is_guest?: boolean;
  diet: "veg" | "jain" | "eggetarian" | "nonveg";
  allergens: string[];
  city: string;
  address: string;
  budget: number;
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

type ErrorBody = {
  error?: { message?: string; problems?: { field: string; message: string }[] };
} | null;

/** Call the API. Never throws: a failure comes back as { ok: false, message } ready to show. */
export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers: { ...(options.body === undefined ? {} : { "content-type": "application/json" }), ...options.headers },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const data = await response.json().catch(() => null);
    if (response.ok) return { ok: true, data: data as T };

    const error = (data as ErrorBody)?.error;
    const problems = error?.problems?.map((p) => (p.field ? `${p.field}: ${p.message}` : p.message)).join(" ");
    return { ok: false, status: response.status, message: problems || error?.message || "Something went wrong." };
  } catch {
    return { ok: false, status: 0, message: "Could not reach the server. Check your connection and try again." };
  }
}
