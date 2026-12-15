export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly requestId?: string;
  public readonly uncertainOutcome: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    requestId?: string,
    uncertainOutcome = false
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.uncertainOutcome = uncertainOutcome;
  }
}

let csrfTokenStore = "";

export function setCsrfToken(token: string) {
  csrfTokenStore = token;
}

export function getCsrfToken(): string {
  return csrfTokenStore;
}

export function generateIdempotencyKey(prefix = "req"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const IS_STATIC_DEMO = import.meta.env.VITE_DEMO_STATIC === "true";

export async function apiFetch<T = any>(
  path: string,
  options?: {
    method?: string;
    body?: unknown;
    idempotencyKey?: string;
    signal?: AbortSignal;
  }
): Promise<T> {
  const method = (options?.method || "GET").toUpperCase();

  if (IS_STATIC_DEMO) {
    const { handleStaticDemoRequest } = await import("./staticDemoApi");
    return handleStaticDemoRequest<T>(path, method, options?.body);
  }

  const headers: Record<string, string> = {};

  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (method !== "GET" && method !== "HEAD" && csrfTokenStore) {
    headers["X-CSRF-Token"] = csrfTokenStore;
  }
  if (options?.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: "include",
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options?.signal
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_UNCERTAIN",
      method === "GET"
        ? "Koneksi ke server terputus. Periksa jaringan lalu muat ulang."
        : "Koneksi terputus saat menyimpan. Status transaksi belum pasti — periksa riwayat transaksi sebelum mencoba lagi dengan kunci yang sama.",
      undefined,
      undefined,
      method !== "GET"
    );
  }

  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const payload = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const errObj = payload?.error;
    throw new ApiError(
      res.status,
      errObj?.code || `HTTP_${res.status}`,
      errObj?.message || `Permintaan gagal (HTTP ${res.status})`,
      errObj?.details,
      errObj?.request_id
    );
  }

  return payload as T;
}
