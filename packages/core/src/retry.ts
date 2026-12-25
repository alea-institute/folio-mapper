/** Waits that together outlast the server's one-minute request window. */
const RETRY_DELAYS_MS = [5_000, 15_000, 20_000, 25_000];

/**
 * Send a request again when the server answers "too many requests".
 *
 * A long list sends many batches. Without a retry, each batch that hits the
 * limit loses its rows.
 */
export async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  for (const delay of RETRY_DELAYS_MS) {
    const res = await fetch(url, init);
    if (res.status !== 429) return res;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return fetch(url, init);
}
