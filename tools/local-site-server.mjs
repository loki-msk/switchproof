// Minimal static server for local conformance checks of the built UI.
//
// The deployed site lives at https://loki-msk.github.io/switchproof/ (a project subpath),
// so the build uses base "/switchproof/". The agentify skill's serve_site.mjs assumes the
// site sits at the server root, so this script serves a parent folder instead:
//
//   logs/local-site/switchproof/...  ->  http://127.0.0.1:8080/switchproof/...
//
// It sends Access-Control-Allow-Origin: * on every response, matching what GitHub Pages
// and Render static sites send for public files. It is a local verification helper only
// and is not deployed.
//
// Usage: node tools/local-site-server.mjs <root folder> [--port 8080] [--host 127.0.0.1]

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function parseArgs(argv) {
  const options = { root: null, port: 8080, host: "127.0.0.1" };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port") options.port = Number(argv[++i]);
    else if (arg === "--host") options.host = argv[++i];
    else if (!options.root) options.root = argv[i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!options.root) throw new Error("Usage: node tools/local-site-server.mjs <root folder> [--port 8080] [--host 127.0.0.1]");
  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) throw new Error("Invalid --port");
  return options;
}

const options = parseArgs(process.argv.slice(2));
const root = path.resolve(options.root);

async function resolveFile(urlPath) {
  const decoded = decodeURIComponent(urlPath.split("?")[0]);
  const candidate = path.resolve(root, `.${decoded}`);
  if (candidate !== root && !candidate.startsWith(root + path.sep)) return null;
  try {
    const info = await stat(candidate);
    if (info.isDirectory()) {
      const index = path.join(candidate, "index.html");
      await stat(index);
      return index;
    }
    if (info.isFile()) return candidate;
  } catch {
    return null;
  }
  return null;
}

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD", "Access-Control-Allow-Origin": "*" });
    response.end();
    return;
  }
  try {
    const file = await resolveFile(request.url || "/");
    if (!file) {
      response.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      });
      response.end("Not found");
      return;
    }
    const body = await readFile(file);
    const headers = {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": body.length,
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    };
    response.writeHead(200, headers);
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*" });
    response.end(`Server error: ${error.message}`);
  }
});

server.listen(options.port, options.host, () => {
  console.log(`Serving ${root} at http://${options.host}:${options.port}/ with Access-Control-Allow-Origin: *`);
});
