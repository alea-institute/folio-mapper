import { ChildProcess, spawn } from "child_process";
import * as fs from "fs";
import * as https from "https";
import * as http from "http";
import * as path from "path";
import log from "electron-log";
import { download, type DownloadProgress } from "./download";
import type { ModelCatalogEntry, ModelDownloadState, ModelStatus } from "./model-catalog";
import { MODEL_CATALOG } from "./model-catalog";

const GITHUB_API_RELEASES =
  "https://api.github.com/repos/mozilla-ai/llamafile/releases/latest";
const READY_POLL_INTERVAL_MS = 1000;
const READY_REQUEST_TIMEOUT_MS = 5000;
const READY_TIMEOUT_MS = 120_000;
const VERSION_CHECK_TIMEOUT_MS = 15_000;
const MIN_MODEL_SIZE = 100_000_000; // 100MB — any real GGUF is much larger

export type LlamafileState =
  | "idle"
  | "preparing"
  | "downloading-runtime"
  | "downloading-model"
  | "starting"
  | "ready"
  | "error";

export interface LlamafileStatus {
  state: LlamafileState;
  progress?: { bytesDownloaded: number; bytesTotal: number };
  runtimeVersion?: string;
  modelName?: string;
  error?: string;
}

interface VersionInfo {
  version: string;
  updated: string;
}

interface ModelDownload {
  controller: AbortController;
  progress?: DownloadProgress;
}

interface LlamafileConfig {
  activeModelId: string | null;
}

export class LlamafileManager {
  private process: ChildProcess | null = null;
  private runtimeDownload: AbortController | null = null;
  private stopped = false;
  /** Older runtimes open a browser without `--nobrowser`; newer ones refuse the flag. */
  private refusesNoBrowser = false;
  private port: number;
  private basePath: string;
  private status: LlamafileStatus = { state: "idle" };
  private modelDownloads = new Map<string, ModelDownload>();
  private failedModelDownloads = new Set<string>();
  /** The model that `setup` downloads, for the overall status. */
  private setupModelId: string | null = null;

  constructor(basePath: string, port: number) {
    this.basePath = basePath;
    this.port = port;
  }

  getStatus(): LlamafileStatus {
    const { state } = this.status;
    if (state === "downloading-model" && this.setupModelId) {
      return { ...this.status, progress: this.modelDownloads.get(this.setupModelId)?.progress };
    }
    return { ...this.status };
  }

  getPort(): number {
    return this.port;
  }

  // --- Config persistence ---

  private getConfigPath(): string {
    return path.join(this.basePath, "llamafile-config.json");
  }

  private loadConfig(): LlamafileConfig {
    try {
      const configPath = this.getConfigPath();
      if (fs.existsSync(configPath)) {
        return JSON.parse(fs.readFileSync(configPath, "utf-8")) as LlamafileConfig;
      }
    } catch {
      // Corrupted config, use defaults
    }
    return { activeModelId: null };
  }

  private saveConfig(config: LlamafileConfig): void {
    fs.writeFileSync(this.getConfigPath(), JSON.stringify(config, null, 2));
  }

  // --- Active model ---

  getActiveModel(): string | null {
    return this.loadConfig().activeModelId;
  }

  setActiveModel(modelId: string): void {
    const entry = MODEL_CATALOG.find((m) => m.id === modelId);
    if (!entry) throw new Error(`Unknown model: ${modelId}`);

    const modelPath = path.join(this.basePath, "models", entry.filename);
    if (!fs.existsSync(modelPath)) {
      throw new Error(`Model not downloaded: ${entry.name}`);
    }

    const config = this.loadConfig();
    config.activeModelId = modelId;
    this.saveConfig(config);
    log.info(`[llamafile] Active model set to: ${entry.name}`);
  }

  /** Choose a model and run it, unless the setup is still on its way to doing so. */
  async activateModel(modelId: string): Promise<void> {
    this.setActiveModel(modelId);
    const { state } = this.status;
    if (state === "ready") await this.restart();
    else if (state === "error" || state === "idle") await this.setup();
  }

  private getActiveModelEntry(): ModelCatalogEntry {
    const config = this.loadConfig();
    if (config.activeModelId) {
      const entry = MODEL_CATALOG.find((m) => m.id === config.activeModelId);
      if (entry) return entry;
    }
    // Default to first recommended or first model
    return MODEL_CATALOG.find((m) => m.recommended) || MODEL_CATALOG[0];
  }

  // --- Model listing ---

  listModels(): ModelStatus[] {
    const config = this.loadConfig();

    return MODEL_CATALOG.map((entry) => {
      const downloaded = this.isInstalled(entry);
      const current = this.modelDownloads.get(entry.id);
      let downloadState: ModelDownloadState = downloaded ? "complete" : "idle";
      if (current) downloadState = "downloading";
      else if (!downloaded && this.failedModelDownloads.has(entry.id)) downloadState = "error";

      return {
        id: entry.id,
        name: entry.name,
        filename: entry.filename,
        description: entry.description,
        sizeBytes: entry.sizeBytes,
        recommended: entry.recommended,
        downloaded,
        active: config.activeModelId === entry.id ||
          (!config.activeModelId && !!entry.recommended && downloaded),
        downloadState,
        downloadProgress: current?.progress,
      };
    });
  }

  // --- Model download/delete ---

  async downloadModel(modelId: string): Promise<void> {
    const entry = MODEL_CATALOG.find((m) => m.id === modelId);
    if (!entry) throw new Error(`Unknown model: ${modelId}`);

    await this.fetchModel(entry);

    // Nothing runs after a failed setup, so run what is now here.
    if (this.status.state === "error") {
      if (!this.isInstalled(this.getActiveModelEntry())) this.setActiveModel(entry.id);
      void this.setup();
    }
  }

  private isInstalled(entry: ModelCatalogEntry): boolean {
    const file = path.join(this.basePath, "models", entry.filename);
    return (fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MIN_MODEL_SIZE;
  }

  /** Download a model. `setup` and the user share one download per model. */
  private async fetchModel(entry: ModelCatalogEntry): Promise<void> {
    if (this.modelDownloads.has(entry.id)) {
      throw new Error(`Already downloading: ${entry.name}`);
    }
    const current: ModelDownload = { controller: new AbortController() };
    this.modelDownloads.set(entry.id, current);
    this.failedModelDownloads.delete(entry.id);
    log.info(`[llamafile] Downloading model ${entry.name}...`);

    const modelsDir = path.join(this.basePath, "models");
    const modelPath = path.join(modelsDir, entry.filename);
    try {
      fs.mkdirSync(modelsDir, { recursive: true });
      await download(entry.url, modelPath, {
        signal: current.controller.signal,
        expectedSize: entry.sizeBytes,
        onProgress: (progress) => {
          current.progress = progress;
        },
      });

      const size = fs.statSync(modelPath).size;
      if (size < MIN_MODEL_SIZE) {
        fs.unlinkSync(modelPath);
        throw new Error(
          `Model download appears corrupt (${(size / 1024 / 1024).toFixed(1)} MB). ` +
          `Expected at least ${MIN_MODEL_SIZE / 1024 / 1024} MB.`
        );
      }
      log.info(`[llamafile] Model ${entry.name} downloaded (${(size / 1024 / 1024 / 1024).toFixed(1)} GB)`);
    } catch (err) {
      if (!current.controller.signal.aborted) this.failedModelDownloads.add(entry.id);
      log.error(`[llamafile] Model ${entry.name} did not download:`, err);
      throw err;
    } finally {
      this.modelDownloads.delete(entry.id);
    }
  }

  deleteModel(modelId: string): void {
    const entry = MODEL_CATALOG.find((m) => m.id === modelId);
    if (!entry) throw new Error(`Unknown model: ${modelId}`);

    this.modelDownloads.get(modelId)?.controller.abort();
    this.failedModelDownloads.delete(modelId);

    const modelPath = path.join(this.basePath, "models", entry.filename);

    if (fs.existsSync(modelPath)) {
      fs.unlinkSync(modelPath);
      log.info(`[llamafile] Deleted model: ${entry.name}`);
    }

    // Clear active model if this was active
    const config = this.loadConfig();
    if (config.activeModelId === modelId) {
      config.activeModelId = null;
      this.saveConfig(config);
    }
  }

  /**
   * Full lifecycle: download runtime + model, then start the server.
   * Designed to be called without awaiting (non-blocking).
   */
  async setup(): Promise<void> {
    this.stopped = false;
    try {
      this.status = { state: "preparing" };
      this.cleanupTmpFiles();
      await this.ensureRuntime();
      await this.ensureModel();
      await this.startActiveModel();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error(`[llamafile] Setup failed: ${msg}`);
      this.status = { state: "error", error: msg };
    }
  }

  /** Remove what an earlier run left behind, but not the files of running downloads. */
  private cleanupTmpFiles(): void {
    const running = MODEL_CATALOG.filter((m) => this.modelDownloads.has(m.id));
    const inUse = new Set(running.map((m) => `${m.filename}.tmp`));
    for (const dir of ["llamafile", "models"]) {
      const fullDir = path.join(this.basePath, dir);
      if (!fs.existsSync(fullDir)) continue;
      for (const file of fs.readdirSync(fullDir)) {
        if (file.endsWith(".tmp") && !inUse.has(file)) {
          try {
            fs.unlinkSync(path.join(fullDir, file));
            log.info(`[llamafile] Cleaned up partial download: ${dir}/${file}`);
          } catch { /* ignore */ }
        }
      }
    }
  }

  /** Update the runtime, or keep the installed one when the update fails. */
  async ensureRuntime(): Promise<void> {
    const installed = this.installedRuntime();
    try {
      await this.updateRuntime(installed);
    } catch (err) {
      if (!installed || this.stopped) throw err;
      log.warn(`[llamafile] No runtime update, keeping ${installed}:`, err);
      this.status = { state: "preparing", runtimeVersion: installed };
    }
  }

  private runtimePath(version: string): string {
    const suffix = process.platform === "win32" ? ".exe" : "";
    return path.join(this.basePath, "llamafile", `llamafile-${version}${suffix}`);
  }

  private installedRuntime(): string | null {
    try {
      const versionFile = path.join(this.basePath, "llamafile", "version.json");
      const { version } = JSON.parse(fs.readFileSync(versionFile, "utf-8")) as VersionInfo;
      return fs.existsSync(this.runtimePath(version)) ? version : null;
    } catch {
      return null; // Not installed, or a damaged file
    }
  }

  private async updateRuntime(installed: string | null): Promise<void> {
    const llamafileDir = path.join(this.basePath, "llamafile");
    fs.mkdirSync(llamafileDir, { recursive: true });

    const versionFile = path.join(llamafileDir, "version.json");

    // Fetch latest release info from GitHub
    this.status = { state: "downloading-runtime" };
    log.info("[llamafile] Checking for latest runtime version...");

    const releaseInfo = await this.fetchJson(GITHUB_API_RELEASES) as {
      tag_name: string;
      assets: Array<{ name: string; browser_download_url: string; size: number }>;
    };

    const latestVersion = releaseInfo.tag_name;
    const binaryName = "llamafile";
    const localBinaryPath = this.runtimePath(latestVersion);
    const localBinaryName = path.basename(localBinaryPath);

    if (installed === latestVersion) {
      log.info(`[llamafile] Runtime ${latestVersion} already present`);
      this.status = {
        ...this.status,
        runtimeVersion: latestVersion,
      };
      return;
    }

    // Find the right asset (the plain "llamafile" binary)
    const asset = releaseInfo.assets.find(
      (a) => a.name === binaryName || a.name === `${binaryName}-${latestVersion}`
    );
    if (!asset) {
      throw new Error(
        `Could not find llamafile binary in release ${latestVersion}. ` +
        `Available assets: ${releaseInfo.assets.map((a) => a.name).join(", ")}`
      );
    }

    log.info(`[llamafile] Downloading runtime ${latestVersion} (${asset.name})...`);
    this.runtimeDownload = new AbortController();
    try {
      await download(asset.browser_download_url, localBinaryPath, {
        signal: this.runtimeDownload.signal,
        expectedSize: asset.size,
        onProgress: (progress) => {
          this.status = { ...this.status, progress };
        },
      });
    } finally {
      this.runtimeDownload = null;
    }

    // Make executable on non-Windows
    if (process.platform !== "win32") {
      fs.chmodSync(localBinaryPath, 0o755);
    }

    // Write version info
    const versionInfo: VersionInfo = {
      version: latestVersion,
      updated: new Date().toISOString(),
    };
    fs.writeFileSync(versionFile, JSON.stringify(versionInfo, null, 2));

    // Clean up old versions
    for (const file of fs.readdirSync(llamafileDir)) {
      if (file.startsWith("llamafile-") && file !== localBinaryName && file !== "version.json") {
        try {
          fs.unlinkSync(path.join(llamafileDir, file));
        } catch {
          // Ignore cleanup errors
        }
      }
    }

    log.info(`[llamafile] Runtime ${latestVersion} ready`);
    this.status = { state: "preparing", runtimeVersion: latestVersion };
  }

  async ensureModel(): Promise<void> {
    const activeEntry = this.getActiveModelEntry();
    if (this.isInstalled(activeEntry)) {
      log.info(`[llamafile] Model already present: ${activeEntry.filename}`);
      this.status = {
        ...this.status,
        modelName: activeEntry.name,
      };
      return;
    }

    this.status = {
      state: "downloading-model",
      runtimeVersion: this.status.runtimeVersion,
    };
    this.setupModelId = activeEntry.id;
    await this.fetchModel(activeEntry);

    // Set as active model
    const config = this.loadConfig();
    if (!config.activeModelId) {
      config.activeModelId = activeEntry.id;
      this.saveConfig(config);
    }

    this.status = {
      ...this.status,
      state: "preparing",
      modelName: activeEntry.name,
    };
  }

  /** Start the active model, and switch if the user chose another one meanwhile. */
  private async startActiveModel(): Promise<void> {
    while (!this.stopped) {
      const started = this.getActiveModelEntry();
      try {
        await this.start(started);
      } catch (err) {
        if (this.getActiveModelEntry().id === started.id) throw err;
        log.warn(`[llamafile] ${started.name} did not start, switching:`, err);
      }
      if (this.getActiveModelEntry().id === started.id) return;
      await this.stopServer();
    }
  }

  private async start(activeEntry: ModelCatalogEntry): Promise<void> {
    const modelsDir = path.join(this.basePath, "models");

    // Find the runtime binary
    const versionFile = path.join(this.basePath, "llamafile", "version.json");
    const { version } = JSON.parse(fs.readFileSync(versionFile, "utf-8")) as VersionInfo;
    const binaryPath = this.runtimePath(version);
    const modelPath = path.join(modelsDir, activeEntry.filename);

    if (!fs.existsSync(binaryPath)) {
      throw new Error(`Runtime binary not found: ${binaryPath}`);
    }
    if (!fs.existsSync(modelPath)) {
      throw new Error(`Model not found: ${modelPath}`);
    }

    this.status = {
      state: "starting",
      runtimeVersion: version,
      modelName: activeEntry.name,
    };
    log.info(`[llamafile] Starting server on port ${this.port}...`);

    const args = [
      "--server",
      ...(this.refusesNoBrowser ? [] : ["--nobrowser"]),
      "--host", "127.0.0.1",
      "--port", String(this.port),
      "-m", modelPath,
      "-ngl", "999",
    ];

    const child = spawn(binaryPath, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.process = child;

    child.stdout.on("data", (data: Buffer) => {
      log.info(`[llamafile] ${data.toString().trimEnd()}`);
    });

    child.stderr.on("data", (data: Buffer) => {
      if (data.includes("invalid argument: --nobrowser")) this.refusesNoBrowser = true;
      log.warn(`[llamafile] ${data.toString().trimEnd()}`);
    });

    // `stopServer` clears `this.process` first, so this reports only an unexpected end.
    // An end before the model is ready rejects the start, whose caller reports it.
    let failure = "The local model stopped.";
    const ended = (reason: string) => {
      log.info(`[llamafile] Server ended: ${reason}`);
      if (this.process !== child) return;
      this.process = null;
      failure = `The local model stopped (${reason}).`;
      if (this.status.state === "ready") {
        this.status = { ...this.status, state: "error", error: failure };
      }
    };
    child.on("exit", (code, signal) => ended(signal ? `signal ${signal}` : `code ${code}`));
    // A failed spawn emits "error" and never "exit".
    child.on("error", (err) => {
      if (child.pid === undefined) ended(err.message);
      else log.error("[llamafile] Server error:", err);
    });

    // Poll until the server responds
    try {
      await this.waitForReady(child, () => failure);
    } catch (err) {
      await this.stopServer(); // A late start would hold the port of the next try
      if (this.refusesNoBrowser && args.includes("--nobrowser") && !this.stopped) {
        return this.start(activeEntry);
      }
      throw err;
    }

    this.status = {
      state: "ready",
      runtimeVersion: version,
      modelName: activeEntry.name,
    };
    log.info("[llamafile] Server is ready");
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.runtimeDownload?.abort();
    for (const { controller } of this.modelDownloads.values()) controller.abort();
    await this.stopServer();
  }

  private async stopServer(): Promise<void> {
    const child = this.process;
    if (!child) return;
    this.process = null;
    // Not "ready" any more: a choice made now must not start a second server.
    this.status = { ...this.status, state: "preparing" };

    log.info("[llamafile] Stopping server...");
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));

    if (process.platform === "win32") {
      spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      child.kill("SIGTERM");
    }

    const timeout = setTimeout(() => child.kill("SIGKILL"), 5000);
    await Promise.race([exited, new Promise((done) => setTimeout(done, 5500))]);
    clearTimeout(timeout);
    this.status = { state: "idle" };
  }

  /** Restart the server (stop + start). Used after model switch. */
  async restart(): Promise<void> {
    await this.stopServer(); // Downloads of other models go on
    try {
      this.status = { state: "preparing" };
      await this.startActiveModel();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log.error(`[llamafile] Restart failed: ${msg}`);
      this.status = { state: "error", error: msg };
    }
  }

  private waitForReady(child: ChildProcess, failure: () => string): Promise<void> {
    const url = `http://127.0.0.1:${this.port}/v1/models`;

    return new Promise((resolve, reject) => {
      const startTime = Date.now();

      const poll = () => {
        if (this.process !== child) {
          reject(new Error(failure()));
          return;
        }
        const left = READY_TIMEOUT_MS - (Date.now() - startTime);
        if (left <= 0) {
          reject(new Error(`Llamafile failed to start within ${READY_TIMEOUT_MS / 1000}s`));
          return;
        }

        const request = http
          .get(url, { timeout: Math.min(left, READY_REQUEST_TIMEOUT_MS) }, (res) => {
            res.resume();
            // Another program on the port can answer after the model has ended.
            if (res.statusCode === 200 && this.process === child) {
              resolve();
            } else {
              setTimeout(poll, READY_POLL_INTERVAL_MS);
            }
          })
          .on("timeout", () => request.destroy())
          .on("error", () => {
            setTimeout(poll, READY_POLL_INTERVAL_MS);
          });
      };

      poll();
    });
  }

  private fetchJson(url: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const doRequest = (requestUrl: string, redirectCount: number) => {
        if (redirectCount > 5) {
          reject(new Error("Too many redirects"));
          return;
        }

        const parsedUrl = new URL(requestUrl);
        const options = {
          hostname: parsedUrl.hostname,
          path: parsedUrl.pathname + parsedUrl.search,
          headers: { "User-Agent": "FOLIO-Mapper-Desktop" },
        };

        const request = https
          .get({ ...options, timeout: VERSION_CHECK_TIMEOUT_MS }, (res) => {
            if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
              doRequest(res.headers.location, redirectCount + 1);
              return;
            }

            if (res.statusCode !== 200) {
              reject(new Error(`HTTP ${res.statusCode} fetching ${requestUrl}`));
              return;
            }

            let body = "";
            res.on("data", (chunk: Buffer) => {
              body += chunk.toString();
            });
            res.on("error", reject);
            res.on("end", () => {
              try {
                resolve(JSON.parse(body));
              } catch {
                reject(new Error(`Invalid JSON from ${requestUrl}`));
              }
            });
          })
          .on("timeout", () => request.destroy(new Error(`No answer from ${requestUrl}`)))
          .on("error", reject);
      };

      doRequest(url, 0);
    });
  }
}
