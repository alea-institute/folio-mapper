import * as fs from "fs";
import * as net from "net";
import { findFreePort } from "./port-finder";

// Below the ranges that Windows, macOS, and Linux hand to outgoing connections,
// so that another program rarely holds the port by chance.
const FIRST_PORT = 28473;
const PORTS_TO_TRY = 20;
const RETRY_MS = 200;

/** Vite's address during development, as set in apps/web/vite.config.ts. */
export const DEV_APP_URL = "http://localhost:58173";

export interface AppPort {
  port: number;
  /** False when another program holds the app's own port. */
  usual: boolean;
}

function isFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
}

function readPort(stateFile: string): number | null {
  try {
    const { port } = JSON.parse(fs.readFileSync(stateFile, "utf-8"));
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : null;
  } catch {
    return null;
  }
}

async function pickPort(): Promise<number> {
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS_TO_TRY; port++) {
    if (await isFree(port)) return port;
  }
  return findFreePort();
}

/**
 * Choose the port that the app's pages load from.
 *
 * The browser engine stores sessions per address, and the port is part of the
 * address. So the first launch picks a port and every later launch reuses it.
 * While another program holds that port, one launch borrows a different one.
 *
 * @param waitMs How long a previous run may take to free the port.
 */
export async function chooseAppPort(stateFile: string, waitMs = 5000): Promise<AppPort> {
  const saved = readPort(stateFile);
  if (saved === null) {
    const port = await pickPort();
    fs.writeFileSync(stateFile, JSON.stringify({ port }));
    return { port, usual: true };
  }

  const deadline = Date.now() + waitMs;
  while (!(await isFree(saved))) {
    if (Date.now() >= deadline) return { port: await findFreePort(), usual: false };
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  return { port: saved, usual: true };
}
