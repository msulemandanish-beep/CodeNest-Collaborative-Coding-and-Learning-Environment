import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
export async function sourceFingerprint() {
  const files = [
    "package.json",
    "package-lock.json",
    "wrangler.jsonc",
    "playwright.config.mjs",
    "client/index.html",
    "client/package.json",
    "client/vite.config.js",
  ];
  async function collect(dir) {
    for (const item of await readdir(dir, { withFileTypes: true })) {
      const path = `${dir}/${item.name}`;
      if (item.isDirectory()) await collect(path);
      else files.push(path);
    }
  }
  for (const path of ["client/src", "shared", "edge", "scripts", "tests"]) await collect(path);
  for (const item of await readdir("client/public", { withFileTypes: true })) {
    if (item.name === "python") continue;
    const path = `client/public/${item.name}`;
    if (item.isDirectory()) await collect(path);
    else files.push(path);
  }
  const hash = createHash("sha256");
  for (const file of files.sort()) {
    hash.update(file);
    hash.update(await readFile(file));
  }
  return hash.digest("hex");
}
