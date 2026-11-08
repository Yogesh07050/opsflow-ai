/**
 * Thin fetch wrapper for the OpsFlow API.
 *
 * - Attaches the in-memory access token.
 * - On 401, performs a single shared refresh (HttpOnly cookie) and retries once.
 * - Normalises the backend error envelope into `ApiError`.
 */

export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
  request_id?: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(status: number, body: ApiErrorBody | null, fallbackMessage = "Request failed") {
    super(body?.error?.message ?? fallbackMessage);
    this.name = "ApiError";
    this.status = status;
    this.code = body?.error?.code ?? `http_${status}`;
    this.details = body?.error?.details ?? null;
    this.requestId = body?.request_id ?? null;
  }

  static is(error: unknown): error is ApiError {
    return error instanceof ApiError;
  }
}

/** Human-readable message for any thrown value (used by toasts and forms). */
export function errorMessage(error: unknown, fallback = "Something went wrong"): string {
  if (ApiError.is(error)) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/* ── Access-token store (memory only; never persisted) ────────────────────── */

let accessToken: string | null = null;

export const tokenStore = {
  get: (): string | null => accessToken,
  set: (token: string | null): void => {
    accessToken = token;
  },
};

/* ── Refresh coordination ─────────────────────────────────────────────────── */

type RefreshHandler = () => Promise<string | null>;
let refreshHandler: RefreshHandler | null = null;
let inflightRefresh: Promise<string | null> | null = null;

/** Registered by the auth provider; returns a new access token or null. */
export function setRefreshHandler(handler: RefreshHandler | null): void {
  refreshHandler = handler;
}

function refreshAccessToken(): Promise<string | null> {
  if (!refreshHandler) return Promise.resolve(null);
  if (!inflightRefresh) {
    inflightRefresh = refreshHandler().finally(() => {
      inflightRefresh = null;
    });
  }
  return inflightRefresh;
}

/* ── Requests ─────────────────────────────────────────────────────────────── */

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, QueryValue>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Send the bearer token (default true). */
  auth?: boolean;
  /** Attempt a refresh + retry on 401 (default true). */
  retryOn401?: boolean;
}

export function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const base = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;
  if (!query) return base;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

async function parseBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, query, headers = {}, signal, auth = true, retryOn401 = true } = options;
  const url = buildUrl(path, query);

  const doFetch = (token: string | null): Promise<Response> => {
    const requestHeaders: Record<string, string> = { Accept: "application/json", ...headers };
    if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
    if (auth && token) requestHeaders["Authorization"] = `Bearer ${token}`;
    return fetch(url, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      signal,
    });
  };

  let response = await doFetch(tokenStore.get());

  if (response.status === 401 && auth && retryOn401) {
    const newToken = await refreshAccessToken();
    if (newToken) response = await doFetch(newToken);
  }

  const parsed = await parseBody(response);
  if (!response.ok) {
    const errorBody =
      parsed && typeof parsed === "object" && "error" in (parsed as Record<string, unknown>)
        ? (parsed as ApiErrorBody)
        : null;
    throw new ApiError(response.status, errorBody, response.statusText || "Request failed");
  }
  return parsed as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};

/* ── Multipart uploads (XHR for progress) ─────────────────────────────────── */

export interface UploadOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

function xhrUpload(
  url: string,
  form: FormData,
  token: string | null,
  options: UploadOptions,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Accept", "application/json");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.withCredentials = false;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && options.onProgress) options.onProgress(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError(0, null, "Network error during upload"));
    xhr.onabort = () => reject(new DOMException("Upload aborted", "AbortError"));
    xhr.onload = () => {
      let body: unknown;
      try {
        body = xhr.responseText ? (JSON.parse(xhr.responseText) as unknown) : undefined;
      } catch {
        body = undefined;
      }
      resolve({ status: xhr.status, body });
    };
    if (options.signal) {
      if (options.signal.aborted) xhr.abort();
      else options.signal.addEventListener("abort", () => xhr.abort(), { once: true });
    }
    xhr.send(form);
  });
}

/**
 * POST a multipart form (file uploads). Behaves like `apiRequest` with respect to the bearer
 * token, the single refresh-and-retry on 401 and the error envelope, and reports upload progress.
 */
export async function uploadForm<T>(path: string, form: FormData, options: UploadOptions = {}): Promise<T> {
  const url = buildUrl(path);
  let result = await xhrUpload(url, form, tokenStore.get(), options);
  if (result.status === 401) {
    const newToken = await refreshAccessToken();
    if (newToken) result = await xhrUpload(url, form, newToken, options);
  }
  if (result.status < 200 || result.status >= 300) {
    const errorBody =
      result.body && typeof result.body === "object" && "error" in (result.body as Record<string, unknown>)
        ? (result.body as ApiErrorBody)
        : null;
    throw new ApiError(result.status, errorBody, "Upload failed");
  }
  return result.body as T;
}

/** Fetch a binary resource (document download) with the bearer token and return a Blob. */
export async function fetchBlob(path: string): Promise<{ blob: Blob; filename: string | null }> {
  const url = buildUrl(path);
  const doFetch = (token: string | null) =>
    fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "same-origin" });
  let response = await doFetch(tokenStore.get());
  if (response.status === 401) {
    const newToken = await refreshAccessToken();
    if (newToken) response = await doFetch(newToken);
  }
  if (!response.ok) {
    const parsed = await parseBody(response);
    const errorBody =
      parsed && typeof parsed === "object" && "error" in (parsed as Record<string, unknown>)
        ? (parsed as ApiErrorBody)
        : null;
    throw new ApiError(response.status, errorBody, "Download failed");
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  return { blob: await response.blob(), filename: match?.[1] ? decodeURIComponent(match[1]) : null };
}
