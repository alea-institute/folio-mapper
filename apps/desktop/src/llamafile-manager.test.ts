import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LlamafileManager } from "./llamafile-manager";
import { MODEL_CATALOG } from "./model-catalog";
import { findFreePort } from "./port-finder";

vi.mock("electron-log", () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

/** Every https request goes to this local server instead of the internet. */
const internet = vi.hoisted(() => ({ port: 0 }));

vi.mock("https", async () => {
  const { get } = await vi.importActual<typeof import("http")>("http");
  return {
    get: (options: http.RequestOptions, callback: (res: http.IncomingMessage) => void) =>
      get({ ...options, hostname: "127.0.0.1", port: internet.port }, callback),
  };
});

const MODEL = MODEL_CATALOG.find((m) => m.recommended)!;
const RELEASE_PATH = "/repos/mozilla-ai/llamafile/releases/latest";

/** A stand-in runtime that answers the readiness check. */
const RUNTIME = `#!/usr/bin/env node
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
require("http").createServer((_req, res) => res.end("{}")).listen(port, "127.0.0.1");
`;

let base: string;
let manager: LlamafileManager;
let server: http.Server;
let respond: http.RequestListener;

function installRuntime(version: string, script = RUNTIME, mode = 0o755): void {
  const dir = path.join(base, "llamafile");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `llamafile-${version}`), script, { mode });
  fs.writeFileSync(path.join(dir, "version.json"), JSON.stringify({ version, updated: "" }));
}

function installModel(filename = MODEL.filename): void {
  const dir = path.join(base, "models");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, filename);
  fs.writeFileSync(file, "");
  fs.truncateSync(file, 100_000_001); // sparse: takes no disk space
}

function release(version: string, size: number): string {
  return JSON.stringify({
    tag_name: version,
    assets: [{ name: "llamafile", browser_download_url: "https://example.com/llamafile", size }],
  });
}

beforeEach(async () => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "llamafile-manager-"));
  respond = (_req, res) => res.writeHead(500).end();
  server = http.createServer((req, res) => respond(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  internet.port = (server.address() as { port: number }).port;
  manager = new LlamafileManager(base, await findFreePort());
});

afterEach(async () => {
  await manager.stop();
  server.closeAllConnections();
  server.close();
});

// The stand-in runtimes are scripts, which Windows cannot start directly.
describe.skipIf(process.platform === "win32")("an installed runtime", () => {
  beforeEach(() => {
    installRuntime("0.9.0");
    installModel();
  });

  it("starts without a network", async () => {
    server.closeAllConnections();
    server.close();
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({ state: "ready", runtimeVersion: "0.9.0" });
  });

  it("starts when GitHub refuses the version check", async () => {
    respond = (_req, res) => res.writeHead(403).end();
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({ state: "ready", runtimeVersion: "0.9.0" });
  });

  it("starts when a newer version fails to download", async () => {
    respond = (req, res) => {
      if (req.url === RELEASE_PATH) res.end(release("0.9.1", 10));
      else res.writeHead(503).end();
    };
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({ state: "ready", runtimeVersion: "0.9.0" });
  });

  it("starts when the release has no file for this app", async () => {
    respond = (_req, res) => res.end(JSON.stringify({ tag_name: "1.0.0", assets: [] }));
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({ state: "ready", runtimeVersion: "0.9.0" });
  });

  it("does not start after the app quits during an update", async () => {
    const downloading = new Promise<void>((resolve) => {
      respond = (req, res) => {
        if (req.url === RELEASE_PATH) res.end(release("0.9.1", 10));
        else resolve(); // never answers
      };
    });
    const setup = manager.setup();
    await downloading;
    await manager.stop();
    await setup;
    expect(manager.getStatus().state).not.toBe("ready");
  });

  it("moves to a newer version when it downloads", async () => {
    respond = (req, res) => {
      res.end(req.url === RELEASE_PATH ? release("0.9.1", RUNTIME.length) : RUNTIME);
    };
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({ state: "ready", runtimeVersion: "0.9.1" });
    expect(fs.existsSync(path.join(base, "llamafile", "llamafile-0.9.0"))).toBe(false);
  });
});

it("reports the failure when no runtime is installed", async () => {
  installModel();
  respond = (_req, res) => res.writeHead(403).end();
  await manager.setup();
  expect(manager.getStatus()).toMatchObject({
    state: "error",
    error: expect.stringContaining("HTTP 403"),
  });
});

describe("a model download", () => {
  const card = () => manager.listModels().find((m) => m.id === MODEL.id)!;
  const partial = () => path.join(base, "models", `${MODEL.filename}.tmp`);
  const sendWhole: http.RequestListener = (_req, res) => {
    res.writeHead(200, { "content-length": "100000001" });
    res.end(Buffer.alloc(100_000_001));
  };
  /** Announce a full file, send its first bytes, and call `then` with the response. */
  const sendStart =
    (then: (res: http.ServerResponse) => void = () => {}): http.RequestListener =>
    (_req, res) => {
      res.writeHead(200, { "content-length": "100000001" });
      res.write(Buffer.alloc(1000), () => then(res));
    };

  it("fails when the connection drops, and then works again", async () => {
    respond = sendStart((res) => setTimeout(() => res.destroy(), 100));
    await expect(manager.downloadModel(MODEL.id)).rejects.toThrow("connection dropped");
    expect(card()).toMatchObject({ downloaded: false, downloadState: "error" });
    expect(fs.existsSync(partial())).toBe(false);

    respond = sendWhole;
    await manager.downloadModel(MODEL.id);
    expect(card()).toMatchObject({ downloaded: true, downloadState: "complete" });
  });

  it("works again after the server refused it", async () => {
    respond = (_req, res) => res.writeHead(503).end();
    await expect(manager.downloadModel(MODEL.id)).rejects.toThrow("HTTP 503");
    respond = sendWhole;
    await manager.downloadModel(MODEL.id);
    expect(card().downloaded).toBe(true);
  });

  it("follows a relative redirect", async () => {
    respond = (req, res) => {
      if (req.url === "/moved") sendWhole(req, res);
      else res.writeHead(302, { location: "/moved" }).end();
    };
    await manager.downloadModel(MODEL.id);
    expect(card().downloaded).toBe(true);
  });

  it("ends when the user deletes the model", async () => {
    respond = sendStart();
    const download = manager.downloadModel(MODEL.id);
    const ended = expect(download).rejects.toThrow();
    await vi.waitFor(() => expect(card().downloadProgress).toBeDefined());
    manager.deleteModel(MODEL.id);
    await ended;
    expect(card().downloadState).toBe("idle");
    expect(fs.existsSync(partial())).toBe(false);
  });

  it("has one writer when the setup already downloads the same model", async () => {
    installRuntime("0.9.0");
    respond = (req, res) => {
      if (req.url === RELEASE_PATH) res.writeHead(403).end();
      else sendStart()(req, res);
    };
    const setup = manager.setup();
    await vi.waitFor(() => expect(manager.getStatus().progress).toBeDefined());
    expect(card().downloadState).toBe("downloading");
    await expect(manager.downloadModel(MODEL.id)).rejects.toThrow("Already downloading");
    await manager.stop();
    await setup;
  });

  it("lets the setup report a dropped connection", async () => {
    installRuntime("0.9.0");
    respond = (req, res) => {
      if (req.url === RELEASE_PATH) res.writeHead(403).end();
      else sendStart((response) => setTimeout(() => response.destroy(), 100))(req, res);
    };
    await manager.setup();
    expect(manager.getStatus().state).toBe("error");
  });
});

describe.skipIf(process.platform === "win32")("starting the model", () => {
  const OTHER = MODEL_CATALOG.find((m) => !m.recommended)!;
  const CRASHES_LATER = RUNTIME.replace(
    'res.end("{}")',
    'res.end("{}", () => setTimeout(() => process.exit(9), 300))',
  );

  beforeEach(() => {
    respond = (_req, res) => res.writeHead(403).end();
  });

  it("reports a runtime that exits at once", async () => {
    installRuntime("0.9.0", "#!/bin/sh\nexit 4\n");
    installModel();
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({
      state: "error",
      error: expect.stringContaining("code 4"),
    });
  });

  it("reports a runtime that the system refuses to run", async () => {
    installRuntime("0.9.0", RUNTIME, 0o644);
    installModel();
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({
      state: "error",
      error: expect.stringContaining("EACCES"),
    });
  });

  it("starts a runtime that refuses the --nobrowser flag", async () => {
    // llamafile 0.10.7 ends with this message.
    installRuntime(
      "0.10.7",
      RUNTIME.replace(
        "\n",
        `\nif (process.argv.includes("--nobrowser")) {
  console.error("error: invalid argument: --nobrowser");
  process.exit(1);
}\n`,
      ),
    );
    installModel();
    await manager.setup();
    expect(manager.getStatus()).toMatchObject({ state: "ready", runtimeVersion: "0.10.7" });
  });

  it("starts the chosen model after a failed setup", async () => {
    installRuntime("0.9.0");
    installModel(OTHER.filename);
    await manager.setup(); // the recommended model cannot download
    expect(manager.getStatus().state).toBe("error");
    await manager.activateModel(OTHER.id);
    expect(manager.getStatus()).toMatchObject({ state: "ready", modelName: OTHER.name });
  });

  it("starts a model that finished downloading after a failed setup", async () => {
    installRuntime("0.9.0");
    await manager.setup();
    expect(manager.getStatus().state).toBe("error");
    respond = (req, res) => {
      if (req.url === RELEASE_PATH) res.writeHead(403).end();
      else res.end(Buffer.alloc(100_000_001));
    };
    await manager.downloadModel(OTHER.id);
    await vi.waitFor(() =>
      expect(manager.getStatus()).toMatchObject({ state: "ready", modelName: OTHER.name }),
    { timeout: 3000 });
  });

  it("runs the model chosen while another one starts", async () => {
    installRuntime("0.9.0");
    installModel();
    installModel(OTHER.filename);
    const setup = manager.setup();
    await vi.waitFor(() => expect(manager.getStatus().state).toBe("starting"));
    await manager.activateModel(OTHER.id);
    await setup;
    expect(manager.getStatus()).toMatchObject({ state: "ready", modelName: OTHER.name });
  });

  it("reports a model that stops by itself, and starts it again", async () => {
    installRuntime("0.9.0", CRASHES_LATER);
    installModel();
    await manager.setup();
    await vi.waitFor(() => expect(manager.getStatus().state).toBe("error"));
    installRuntime("0.9.0");
    await manager.activateModel(MODEL.id);
    expect(manager.getStatus().state).toBe("ready");
  });

  it("keeps a running download when another model starts", async () => {
    installRuntime("0.9.0");
    installModel(OTHER.filename);
    await manager.setup(); // the recommended model cannot download
    let finish = () => {};
    respond = (req, res) => {
      if (req.url === RELEASE_PATH) return void res.writeHead(403).end();
      res.writeHead(200, { "content-length": "100000001" });
      res.write(Buffer.alloc(1000));
      finish = () => res.end(Buffer.alloc(100_000_001 - 1000));
    };
    const download = manager.downloadModel(MODEL.id);
    const partial = path.join(base, "models", `${MODEL.filename}.tmp`);
    await vi.waitFor(() => expect(fs.existsSync(partial)).toBe(true));
    await manager.activateModel(OTHER.id);
    expect(manager.getStatus().state).toBe("ready");
    finish();
    await download;
    expect(manager.listModels().find((m) => m.id === MODEL.id)!.downloaded).toBe(true);
  });

  it("runs the model chosen while another one fails to start", async () => {
    installRuntime(
      "0.9.0",
      RUNTIME.replace(
        "\n",
        `\nif (process.argv.join().includes("${MODEL.filename}")) return void setTimeout(process.exit, 300, 3);\n`,
      ),
    );
    installModel();
    installModel(OTHER.filename);
    const setup = manager.setup();
    await vi.waitFor(() => expect(manager.getStatus().state).toBe("starting"));
    await manager.activateModel(OTHER.id);
    await setup;
    expect(manager.getStatus()).toMatchObject({ state: "ready", modelName: OTHER.name });
  });

  it("starts one server when two choices follow each other quickly", async () => {
    // Takes a while to end and to listen, and logs each start.
    const starts = path.join(base, "starts");
    installRuntime(
      "0.9.0",
      `#!/usr/bin/env node
require("fs").appendFileSync(${JSON.stringify(starts)}, process.argv.join(" ") + "\\n");
process.on("SIGTERM", () => setTimeout(() => process.exit(0), 400));
const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
const server = require("http").createServer((_req, res) => res.end("{}"));
setTimeout(() => server.listen(port, "127.0.0.1"), 800);
`,
    );
    const [first, second] = MODEL_CATALOG.filter((m) => !m.recommended);
    for (const { filename } of [MODEL, first, second]) installModel(filename);
    await manager.setup();
    const choice = manager.activateModel(first.id);
    await new Promise((done) => setTimeout(done, 100));
    await Promise.all([choice, manager.activateModel(second.id)]);
    expect(manager.getStatus()).toMatchObject({ state: "ready", modelName: second.name });
    const lines = fs.readFileSync(starts, "utf-8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain(second.filename);
  }, 15_000);

  it("gives up on a model server that accepts connections and never answers", async () => {
    installRuntime("0.9.0", RUNTIME.replace('res.end("{}")', "{}"));
    installModel();
    const setup = manager.setup();
    await vi.waitFor(() => expect(manager.getStatus().state).toBe("starting"));
    await new Promise((done) => setTimeout(done, 1500)); // the request is open now
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 121_000);
    try {
      await setup;
    } finally {
      clock.mockRestore();
    }
    expect(manager.getStatus()).toMatchObject({
      state: "error",
      error: expect.stringContaining("within 120s"),
    });
  }, 15_000);
});
