// Development-only server. It serves the actual runner modules, without a bundler.
// Bind to loopback and expose only the explicit test/runtime paths below.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let networkProbeRequests = 0;
const routes = new Map([
  ["/", "tests/browser-runner.html"],
  ["/tests/browser-runner.mjs", "tests/browser-runner.mjs"],
  ["/client/src/python/runner.js", "client/src/python/runner.js"],
  ["/client/src/python/python-worker.js", "client/src/python/python-worker.js"],
  ["/shared/missions.mjs", "shared/missions.mjs"],
]);
const runtime = new Set([
  "pyodide.js",
  "pyodide.asm.js",
  "pyodide.asm.wasm",
  "python_stdlib.data",
  "pyodide-lock.json",
  "manifest.json",
]);
createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  if (path === "/probe-private") {
    networkProbeRequests++;
    res.writeHead(200);
    res.end("PRIVATE_SENTINEL");
    return;
  }
  if (path === "/probe-count") {
    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ networkProbeRequests }));
    return;
  }
  let file = routes.get(path);
  if (path.startsWith("/python/") && runtime.has(path.slice(8))) file = "client/public" + path;
  if (!file) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  try {
    const bytes = await readFile(resolve(root, file));
    res.writeHead(200, {
      "Content-Type": file.endsWith(".html")
        ? "text/html"
        : /\.(m?js)$/.test(file)
          ? "text/javascript"
          : file.endsWith(".wasm")
            ? "application/wasm"
            : "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(bytes);
  } catch (e) {
    res.writeHead(500);
    res.end("Test asset unavailable");
  }
})
  .on("upgrade", (_req, socket) => {
    networkProbeRequests++;
    socket.destroy();
  })
  .listen(8799, "127.0.0.1", () => console.log("Runner validation: http://127.0.0.1:8799"));
