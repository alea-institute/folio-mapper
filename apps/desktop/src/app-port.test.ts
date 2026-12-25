import * as fs from "fs";
import * as net from "net";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chooseAppPort, DEV_APP_URL } from "./app-port";

let stateFile: string;
const servers: net.Server[] = [];

function occupy(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    servers.push(server);
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

beforeEach(() => {
  stateFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "app-port-")), "app-port.json");
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise((done) => server.close(done));
  }
});

describe("chooseAppPort", () => {
  it("returns the same port on every launch", async () => {
    const first = await chooseAppPort(stateFile, 0);
    expect(first.usual).toBe(true);
    expect(await chooseAppPort(stateFile, 0)).toEqual(first);
  });

  it("picks another port for a second user of the computer, and keeps it", async () => {
    const other = await chooseAppPort(stateFile, 0);
    await occupy(other.port);
    const mine = path.join(path.dirname(stateFile), "mine.json");
    const chosen = await chooseAppPort(mine, 0);
    expect(chosen.usual).toBe(true);
    expect(chosen.port).not.toBe(other.port);
    expect(await chooseAppPort(mine, 0)).toEqual(chosen);
  });

  it("waits for the previous run to free the port", async () => {
    const { port } = await chooseAppPort(stateFile, 0);
    const previous = await occupy(port);
    setTimeout(() => previous.close(), 300);
    expect(await chooseAppPort(stateFile, 3000)).toEqual({ port, usual: true });
  });

  it("borrows another port for one launch while the usual one is taken", async () => {
    const { port } = await chooseAppPort(stateFile, 0);
    const blocker = await occupy(port);
    const borrowed = await chooseAppPort(stateFile, 0);
    expect(borrowed.usual).toBe(false);
    expect(borrowed.port).not.toBe(port);

    await new Promise((done) => blocker.close(done));
    expect(await chooseAppPort(stateFile, 0)).toEqual({ port, usual: true });
  });

  it.each(["", "not json", '{"port":"80"}', '{"port":70000}'])(
    "starts over from a damaged file: %s",
    async (content) => {
      fs.writeFileSync(stateFile, content);
      const chosen = await chooseAppPort(stateFile, 0);
      expect(chosen.usual).toBe(true);
      expect(await chooseAppPort(stateFile, 0)).toEqual(chosen);
    },
  );
});

it("opens the port that Vite serves during development", () => {
  const config = fs.readFileSync(path.join(__dirname, "../../web/vite.config.ts"), "utf-8");
  const [, port] = config.match(/server: \{\s*port: (\d+)/) ?? [];
  expect(DEV_APP_URL).toBe(`http://localhost:${port}`);
});
