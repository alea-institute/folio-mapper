import * as fs from "fs";
import * as http from "http";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { download } from "./download";

let dest: string;
let server: http.Server;
let respond: http.RequestListener;
let url: string;
const signal = new AbortController().signal;

beforeEach(async () => {
  dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "download-")), "file");
  server = http.createServer((req, res) => respond(req, res));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/file`;
});

afterEach(() => {
  server.closeAllConnections();
  server.close();
});

it("writes the whole file and reports the server's size", async () => {
  respond = (_req, res) => res.writeHead(200, { "content-length": "5" }).end("hello");
  const seen: unknown[] = [];
  await download(url, dest, { signal, expectedSize: 9, onProgress: (p) => seen.push(p) });
  expect(fs.readFileSync(dest, "utf-8")).toBe("hello");
  expect(seen.at(-1)).toEqual({ bytesDownloaded: 5, bytesTotal: 5 });
});

it.each([
  ["before the first byte", false],
  ["halfway", true],
])("fails when the server goes silent %s", async (_when, sendsStart) => {
  respond = (_req, res) => {
    if (sendsStart) res.writeHead(200, { "content-length": "5" }).write("he");
  };
  await expect(download(url, dest, { signal, stallTimeoutMs: 200 })).rejects.toThrow(
    "stopped sending",
  );
  expect(fs.readdirSync(path.dirname(dest))).toEqual([]);
});

it.each([
  ["size", "content-length: 5\r\n\r\nhe"],
  ["chunks", "transfer-encoding: chunked\r\n\r\n2\r\nhe\r\n"],
  ["neither", "\r\nhe"],
])("fails when the connection ends early, with %s announced", async (_what, rest) => {
  respond = (_req, res) => res.socket!.end(`HTTP/1.1 200 OK\r\nconnection: close\r\n${rest}`);
  await expect(download(url, dest, { signal, expectedSize: 5 })).rejects.toThrow();
  expect(fs.readdirSync(path.dirname(dest))).toEqual([]);
});

it("accepts a whole file that arrives in chunks", async () => {
  respond = (_req, res) => {
    res.write("he");
    res.end("llo");
  };
  const seen: unknown[] = [];
  await download(url, dest, { signal, expectedSize: 6, onProgress: (p) => seen.push(p) });
  expect(fs.readFileSync(dest, "utf-8")).toBe("hello");
  expect(seen.at(-1)).toEqual({ bytesDownloaded: 5, bytesTotal: 6 });
});

it("stops after ten redirects", async () => {
  let hits = 0;
  respond = (_req, res) => {
    hits += 1;
    res.writeHead(302, { location: "/file" }).end();
  };
  await expect(download(url, dest, { signal })).rejects.toThrow("Too many redirects");
  expect(hits).toBe(11);
});
