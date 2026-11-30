#!/usr/bin/env node
// A static file server for the repo, for the UI demo and the browser tests:
//   node tools/serve.mjs [port]     then open http://localhost:8790/ui/demo.html
// Serves only files under the repo, read-only, on localhost.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

export function serve(port = 8790) {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^([/\\])+/, "");
    if (!path || path === ".") return void res.writeHead(302, { Location: "/ui/demo.html" }).end();
    const file = join(ROOT, path);
    if (!file.startsWith(ROOT) || file.split(sep).includes("node_modules")) return void res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store" }).end(body);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] || process.env.PORT || 8790);
  await serve(port);
  console.log(`cfb-kit: http://localhost:${port}/ui/demo.html`);
}
