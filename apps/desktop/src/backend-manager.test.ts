import * as fs from "fs";
import * as http from "http";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackendManager } from "./backend-manager";
import { findFreePort } from "./port-finder";

vi.mock("electron-log", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

/** A stand-in backend that answers the health check, then exits when asked to. */
const HEALTHY = `#!/usr/bin/env node
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
require("http").createServer((req, res) => {
  res.end(process.env.FOLIO_MAPPER_LOCAL_TOKEN);
  if (req.url === "/crash") process.exit(3);
}).listen(port, "127.0.0.1");
`;

let resources: string;
let manager: BackendManager;
let port: number;

function installBackend(script: string): void {
  const dir = path.join(resources, "backend");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "run_desktop"), script, { mode: 0o755 });
}

function get(pathname: string): Promise<string> {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${port}${pathname}`, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve(body));
      })
      .on("error", reject);
  });
}

beforeEach(async () => {
  resources = fs.mkdtempSync(path.join(os.tmpdir(), "backend-manager-"));
  port = await findFreePort();
  manager = new BackendManager(port);
});

afterEach(async () => {
  await manager.stop();
});

// The stand-in backends are scripts, which Windows cannot start directly.
describe.skipIf(process.platform === "win32")("BackendManager", () => {
  it("reports a backend that is missing", async () => {
    manager.start(resources);
    await expect(manager.waitForReady()).rejects.toThrow("ENOENT");
  });

  it("reports a backend that exits before it is ready", async () => {
    installBackend("#!/bin/sh\nexit 7\n");
    manager.start(resources);
    await expect(manager.waitForReady()).rejects.toThrow("exited with code 7");
  });

  it("does not mistake another program's answer for a backend that exited", async () => {
    const other = http.createServer((_req, res) => res.end()).listen(port, "127.0.0.1");
    try {
      installBackend("#!/bin/sh\nexit 1\n");
      manager.start(resources);
      await new Promise((done) => setTimeout(done, 500));
      await expect(manager.waitForReady()).rejects.toThrow("exited with code 1");
    } finally {
      other.close();
    }
  });

  it("gives up on a backend that accepts connections and never answers", async () => {
    const sockets: net.Socket[] = [];
    const silent = net.createServer((socket) => sockets.push(socket)).listen(port, "127.0.0.1");
    try {
      installBackend("#!/bin/sh\nexec sleep 30\n");
      manager.start(resources);
      await expect(manager.waitForReady(1000)).rejects.toThrow("did not start within 1s");
    } finally {
      sockets.forEach((socket) => socket.destroy());
      silent.close();
    }
  });

  it("reports a crash after startup, and restarts with the same token", async () => {
    installBackend(HEALTHY);
    const crashed = new Promise<Error>((resolve) => manager.onCrash(resolve));
    manager.start(resources);
    await manager.waitForReady();
    const token = await get("/");
    await get("/crash").catch(() => "");
    expect((await crashed).message).toContain("exited with code 3");

    manager.start(resources);
    await manager.waitForReady();
    expect(await get("/")).toBe(token);
  });

  it("does not report a stop as a crash", async () => {
    installBackend(HEALTHY);
    const onCrash = vi.fn();
    manager.onCrash(onCrash);
    manager.start(resources);
    await manager.waitForReady();
    await manager.stop();
    expect(onCrash).not.toHaveBeenCalled();
  });
});
