// Keep the deadline in effect while the response body is being read.
export async function fetchWithTimeout<T>(
  url: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
  timeoutMs = 10000,
): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    return await read(await fetch(url, { ...init, signal: abort.signal }));
  } finally {
    clearTimeout(timer);
  }
}
