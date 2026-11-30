import { mkdir, copyFile, stat, writeFile } from "node:fs/promises";
const files = ["pyodide.js", "pyodide.asm.js", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];
await mkdir("client/public/python", { recursive: true });
let total = 0;
for (const name of files) {
  const source = `node_modules/pyodide/${name}`,
    info = await stat(source);
  if (info.size > 25 * 1024 * 1024) throw new Error(`${name} exceeds the static asset limit`);
  const assetName = name === "python_stdlib.zip" ? "python_stdlib.data" : name;
  await copyFile(source, `client/public/python/${assetName}`);
  total += info.size;
}
await writeFile(
  "client/public/python/manifest.json",
  JSON.stringify(
    {
      version: "0.26.4",
      bytes: total,
      files: files.map((name) => (name === "python_stdlib.zip" ? "python_stdlib.data" : name)),
    },
    null,
    2,
  ),
);
console.log(`Prepared Python: ${total} bytes.`);
