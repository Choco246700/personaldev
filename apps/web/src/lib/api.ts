export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public issues?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", "x-timezone": tz() },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
      credentials: "same-origin",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "offline", "Couldn't reach LifePilot. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined") window.location.href = "/sign-in";
    const err = (data as { error?: { code: string; message: string; issues?: { path: string; message: string }[] } }).error;
    throw new ApiError(res.status, err?.code ?? "error", err?.message ?? "Something went wrong.", err?.issues);
  }
  return data as T;
}

/** API responses carry dates as ISO strings. */
export type Wire<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Wire<U>[]
    : T extends object
      ? { [K in keyof T]: Wire<T[K]> }
      : T;

/**
 * Uploads a file with progress (fetch can't report upload progress yet).
 * Resolves with the API's JSON, rejects with an ApiError.
 */
export function uploadFile<T>(path: string, form: FormData, onProgress?: (fraction: number) => void): { promise: Promise<T>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<T>((resolve, reject) => {
    xhr.open("POST", `/api/v1${path}`);
    xhr.setRequestHeader("x-timezone", tz());
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      const data = xhr.response ?? {};
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data as T);
      if (xhr.status === 401) window.location.href = "/sign-in";
      const err = (data as { error?: { code: string; message: string } }).error;
      reject(new ApiError(xhr.status, err?.code ?? "error", err?.message ?? "The upload didn't go through."));
    };
    xhr.onerror = () => reject(new ApiError(0, "offline", "Couldn't reach LifePilot. Check your connection and try again."));
    xhr.onabort = () => reject(new ApiError(0, "aborted", "Upload cancelled."));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
