import { ChildProcess, spawn } from "child_process";
import * as crypto from "crypto";
import * as http from "http";
import * as path from "path";
import log from "electron-log";

const HEALTH_POLL_INTERVAL_MS = 500;
const HEALTH_REQUEST_TIMEOUT_MS = 5000;
const STARTUP_TIMEOUT_MS = 60_000;

export class BackendManager {
  private process: ChildProcess | null = null;
  private port: number;
  private _localToken: string | null = null;
  private failure: Error | null = null;
  private ready = false;
  private stopping = false;
  private crashHandler: (error: Error) => void = () => {};

  constructor(port: number) {
    this.port = port;
  }

  /** Call `handler` when the backend ends by itself after it was ready. */
  onCrash(handler: (error: Error) => void): void {
    this.crashHandler = handler;
  }

  /** The local auth token emitted by the backend on startup. */
  get localToken(): string | null {
    return this._localToken;
  }

  start(resourcesPath: string): void {
    const backendExe = path.join(
      resourcesPath,
      "backend",
      process.platform === "win32" ? "run_desktop.exe" : "run_desktop"
    );
    const webDir = path.join(resourcesPath, "web");

    this.failure = null;
    this.ready = false;
    this.stopping = false;

    // The page keeps the token it read first, so a restarted backend must accept the same one.
    this._localToken ??= crypto.randomBytes(32).toString("base64url");
    log.info(`Starting backend: ${backendExe} --port ${this.port} --web-dir ${webDir}`);

    // If this app crashes, the backend must exit and free the port for the next launch.
    const args = ["--port", String(this.port), "--web-dir", webDir, "--exit-with-parent"];
    const child = spawn(backendExe, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, FOLIO_MAPPER_LOCAL_TOKEN: this._localToken },
    });

    this.process = child;

    child.stdout.on("data", (data: Buffer) => {
      log.info(`[backend] ${data.toString().trimEnd()}`);
    });

    child.stderr.on("data", (data: Buffer) => {
      log.warn(`[backend] ${data.toString().trimEnd()}`);
    });

    const ended = (error: Error) => {
      log.info(error.message);
      if (this.process !== child) return;
      this.process = null;
      this.failure = error;
      if (this.ready && !this.stopping) this.crashHandler(error);
    };
    child.on("exit", (code, signal) => {
      ended(new Error(`Backend exited with ${signal ? `signal ${signal}` : `code ${code}`}`));
    });
    // A failed spawn emits "error" and never "exit".
    child.on("error", (err) => {
      if (child.pid === undefined) ended(new Error(`Backend could not start: ${err.message}`));
      else log.error("Backend error:", err);
    });
  }

  /** Resolve when the backend answers; reject as soon as it has ended, or after the timeout. */
  waitForReady(timeoutMs = STARTUP_TIMEOUT_MS): Promise<void> {
    const url = `http://127.0.0.1:${this.port}/api/health`;

    return new Promise((resolve, reject) => {
      const startTime = Date.now();

      const poll = () => {
        if (this.failure) {
          reject(this.failure);
          return;
        }
        const left = timeoutMs - (Date.now() - startTime);
        if (left <= 0) {
          reject(new Error(`Backend did not start within ${timeoutMs / 1000}s`));
          return;
        }

        const request = http
          .get(url, { timeout: Math.min(left, HEALTH_REQUEST_TIMEOUT_MS) }, (res) => {
            res.resume();
            // Another program on the port can answer after the backend has given up.
            if (res.statusCode === 200 && !this.failure) {
              this.ready = true;
              resolve();
            } else {
              setTimeout(poll, HEALTH_POLL_INTERVAL_MS);
            }
          })
          .on("timeout", () => request.destroy())
          .on("error", () => {
            setTimeout(poll, HEALTH_POLL_INTERVAL_MS);
          });
      };

      poll();
    });
  }

  async stop(): Promise<void> {
    if (!this.process) return;
    this.stopping = true;

    log.info("Stopping backend...");

    if (process.platform === "win32") {
      // On Windows, kill the entire process tree (PyInstaller may spawn children)
      spawn("taskkill", ["/PID", String(this.process.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } else {
      this.process.kill("SIGTERM");
    }

    // Wait briefly for graceful shutdown
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(() => {
        if (this.process) {
          this.process.kill("SIGKILL");
        }
        resolve();
      }, 5000);

      if (this.process) {
        this.process.on("exit", () => {
          clearTimeout(timeout);
          resolve();
        });
      } else {
        clearTimeout(timeout);
        resolve();
      }
    });

    this.process = null;
  }
}
