import { readFile, readdir, stat, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, dirname } from "node:path";
import { parse } from "@babel/parser";
import { missions } from "../shared/missions.mjs";
import { sourceFingerprint } from "./source-fingerprint.mjs";
const results = [];
let failures = 0;
const record = (name, passed, detail = "") => {
  results.push({ name, passed, detail });
  if (!passed) failures++;
  console.log(`${passed ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const files = ["client/vite.config.js"];
async function collect(dir) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    const path = dir + "/" + item.name;
    if (item.isDirectory()) await collect(path);
    else if (/\.(jsx?|mjs)$/.test(item.name)) files.push(path);
  }
}
for (const dir of ["edge", "shared", "client/src"]) await collect(dir);
for (const file of files) {
  try {
    const tree = parse(await readFile(file, "utf8"), { sourceType: "module", plugins: ["jsx"] });
    for (const node of tree.program.body) {
      if (node.type !== "ImportDeclaration") continue;
      const specifier = node.source.value.split("?")[0];
      if (specifier.startsWith("cloudflare:")) continue;
      if (specifier.startsWith(".")) await stat(resolve(dirname(file), specifier));
      else createRequire(resolve(file)).resolve(specifier);
    }
    record(`Parse and imports: ${file}`, true);
  } catch (e) {
    record(`Parse and imports: ${file}`, false, e.message);
  }
}
record("Ten unique missions", missions.length === 10 && new Set(missions.map((m) => m.id)).size === 10);
for (const m of missions)
  record(
    `Mission ${m.id}: reviewed content and private checks`,
    m.hints.length === 3 &&
      !!m.notes &&
      !!m.solution &&
      m.tests.length >= 2 &&
      !!m.check.solution &&
      m.check.tests.length >= 2 &&
      m.prediction.answer < m.prediction.choices.length,
  );
const manifest = JSON.parse(await readFile("client/public/python/manifest.json", "utf8"));
let total = 0;
for (const file of manifest.files) {
  const { size } = await stat("client/public/python/" + file);
  total += size;
  record(`Python asset under 25 MiB: ${file}`, size <= 25 * 1024 * 1024);
}
record("Python download manifest matches actual bytes", total === manifest.bytes, String(total));
await mkdir("test-results", { recursive: true });
await writeFile(
  "test-results/source-checks.json",
  JSON.stringify(
    {
      at: new Date().toISOString(),
      sourceHash: await sourceFingerprint(),
      scope: "Static checks only; not build, browser, security or deployment proof",
      results,
    },
    null,
    2,
  ),
);
process.exitCode = failures ? 1 : 0;
