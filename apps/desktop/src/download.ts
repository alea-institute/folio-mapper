import * as fs from "fs";
import * as http from "http";
import * as https from "https";
import { pipeline } from "stream/promises";

const MAX_REDIRECTS = 10;
const STALL_TIMEOUT_MS = 60_000;

export interface DownloadProgress {
  bytesDownloaded: number;
  bytesTotal: number;
}

export interface DownloadOptions {
  /** Aborts the download. */
  signal: AbortSignal;
  /** Used for the progress when the server sends chunks without a total size. */
  expectedSize?: number;
  onProgress?: (progress: DownloadProgress) => void;
  /** How long the server may send nothing before the download fails. */
  stallTimeoutMs?: number;
}

function request(url: URL, signal: AbortSignal, stallTimeoutMs: number) {
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const client = url.protocol === "https:" ? https : http;
    const options: http.RequestOptions = {
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      headers: { "User-Agent": "FOLIO-Mapper-Desktop" },
      signal,
      timeout: stallTimeoutMs,
    };
    let body: http.IncomingMessage | undefined;
    const req = client.get(options, (res) => resolve((body = res)));
    // Also fires while the body arrives.
    req.on("timeout", () => (body ?? req).destroy(new Error("the server stopped sending")));
    req.on("error", reject);
  });
}

/** Download `url` to `destPath`, which appears only when the file is whole. */
export async function download(
  url: string,
  destPath: string,
  { signal, expectedSize = 0, onProgress, stallTimeoutMs = STALL_TIMEOUT_MS }: DownloadOptions,
): Promise<void> {
  let target = new URL(url);
  let res = await request(target, signal, stallTimeoutMs);
  for (let hops = 0; res.statusCode! >= 300 && res.statusCode! < 400 && res.headers.location; ) {
    res.resume();
    if (++hops > MAX_REDIRECTS) throw new Error("Too many redirects");
    target = new URL(res.headers.location, target);
    res = await request(target, signal, stallTimeoutMs);
  }
  if (res.statusCode !== 200) {
    res.resume();
    throw new Error(`HTTP ${res.statusCode} downloading ${target.host}${target.pathname}`);
  }
  // Without a size or chunks, a cut-off file ends exactly like a whole one.
  if (!res.headers["content-length"] && !res.headers["transfer-encoding"]) {
    res.destroy();
    throw new Error(
      `${target.host} did not announce the size of the file, so a partial file would look complete.`,
    );
  }

  const bytesTotal = Number(res.headers["content-length"]) || expectedSize;
  let bytesDownloaded = 0;
  res.on("data", (chunk: Buffer) => {
    bytesDownloaded += chunk.length;
    if (bytesTotal > 0) onProgress?.({ bytesDownloaded, bytesTotal });
  });

  const tmpPath = `${destPath}.tmp`;
  try {
    await pipeline(res, fs.createWriteStream(tmpPath), { signal });
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    const message = err instanceof Error ? err.message : String(err);
    const reason = message === "aborted" ? "the connection dropped" : message; // Node's wording
    throw new Error(`The download stopped before it finished (${reason}).`);
  }
}
