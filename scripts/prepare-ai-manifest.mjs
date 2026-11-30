import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const repo = "mlc-ai/Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
  revision = "b0c035a7873e2f0db0eef83c910c92b34b44af80";
const base = `https://huggingface.co/${repo}/resolve/${revision}/`;
const get = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw Error("Asset metadata unavailable: " + r.status);
  return r;
};
const tree = await (await get(`https://huggingface.co/api/models/${repo}/tree/${revision}`)).json();
const tensors = await (await get(base + "tensor-cache.json")).json();
const paths = [
  "mlc-chat-config.json",
  "tensor-cache.json",
  "tokenizer.json",
  ...tensors.records.map((r) => r.dataPath),
];
const manifest = [];
for (const path of paths) {
  const entry = tree.find((item) => item.path === path);
  if (!entry) throw Error("Missing " + path);
  let sha256 = entry.lfs?.oid;
  if (!sha256) {
    const bytes = await (await get(base + path)).arrayBuffer();
    sha256 = createHash("sha256").update(new Uint8Array(bytes)).digest("hex");
  }
  manifest.push({
    url: base + path,
    bytes: entry.size,
    sha256,
    cache: path === "mlc-chat-config.json" ? "webllm/config" : "webllm/model",
  });
}
const gh = await (await get("https://api.github.com/repos/mlc-ai/binary-mlc-llm-libs/commits/main")).json();
const wasm = `https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/${gh.sha}/web-llm-models/v0_2_84/base/Qwen2-0.5B-Instruct-q4f16_1_cs1k-webgpu.wasm`;
const bytes = new Uint8Array(await (await get(wasm)).arrayBuffer());
manifest.push({
  url: wasm,
  bytes: bytes.byteLength,
  sha256: createHash("sha256").update(bytes).digest("hex"),
  cache: "webllm/wasm",
});
const total = manifest.reduce((sum, item) => sum + item.bytes, 0);
if (total >= 1000000000) throw Error("Model exceeds the 1 GB budget");
await writeFile(
  "client/src/ai/model-manifest.json",
  JSON.stringify(
    {
      id: "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
      base,
      wasm,
      total,
      gpuMB: 944.62,
      context: 4096,
      revision,
      files: manifest,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    model: repo,
    files: manifest.length,
    totalBytes: total,
    under1GB: total < 1000000000,
    downloaded: "Metadata, tokenizer and model library only; no weight shards",
  }),
);
