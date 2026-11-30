import test from "node:test";
import assert from "node:assert/strict";
import { downloadModel, inspectModel } from "../client/src/ai/model-download.js";
const MB = 1024 * 1024;
function fixture(bytes) {
  const buckets = new Map();
  globalThis.location = { origin: "http://model-test.invalid" };
  globalThis.caches = {
    open: async (name) => {
      if (!buckets.has(name)) {
        const values = new Map();
        buckets.set(name, {
          match: async (url) => values.get(String(url))?.clone(),
          put: async (url, response) => values.set(String(url), response.clone()),
          delete: async (url) => values.delete(String(url)),
        });
      }
      return buckets.get(name);
    },
  };
  return {
    buckets,
    manifest: async () => {
      const sha256 = Buffer.from(await crypto.subtle.digest("SHA-256", bytes)).toString("hex");
      return {
        total: bytes.length,
        files: [
          { url: "https://model-test.invalid/pinned.bin", cache: "test/model", bytes: bytes.length, sha256 },
        ],
      };
    },
  };
}
test("interrupted model file resumes saved portions and completed models need zero fetches", async () => {
  const bytes = new Uint8Array(10 * MB).fill(19),
    f = fixture(bytes),
    manifest = await f.manifest(),
    requests = [];
  let interrupt = true;
  globalThis.fetch = async (_url, options) => {
    const [, a, b] = options.headers.Range.match(/bytes=(\d+)-(\d+)/),
      start = Number(a),
      end = Number(b);
    requests.push(start);
    if (start && interrupt) throw new TypeError("network error");
    return new Response(bytes.slice(start, end + 1), {
      status: 206,
      headers: { "Content-Range": `bytes ${start}-${end}/${bytes.length}` },
    });
  };
  await assert.rejects(downloadModel(manifest, new AbortController().signal, () => {}));
  assert.deepEqual(await inspectModel(manifest), { bytes: 8 * MB, cached: false });
  interrupt = false;
  requests.length = 0;
  const progress = [];
  await downloadModel(manifest, new AbortController().signal, (n) => progress.push(n));
  assert.deepEqual(requests, [8 * MB]);
  assert.deepEqual(await inspectModel(manifest), { bytes: bytes.length, cached: true });
  assert.equal(progress.at(-1), bytes.length);
  assert.ok(progress.every((n) => n >= 0 && n <= bytes.length));
  requests.length = 0;
  await downloadModel(manifest, new AbortController().signal, () => {});
  assert.equal(requests.length, 0);
});
test("wrong file ranges and integrity failures never become a ready model", async () => {
  const bytes = new Uint8Array(100).fill(3),
    manifest = await fixture(bytes).manifest();
  globalThis.fetch = async () =>
    new Response(bytes, { status: 206, headers: { "Content-Range": "bytes 1-100/100" } });
  await assert.rejects(
    downloadModel(manifest, new AbortController().signal, () => {}),
    /resume/,
  );
  assert.equal((await inspectModel(manifest)).cached, false);
  globalThis.fetch = async () =>
    new Response(new Uint8Array(100).fill(4), {
      status: 206,
      headers: { "Content-Range": "bytes 0-99/100" },
    });
  await assert.rejects(
    downloadModel(manifest, new AbortController().signal, () => {}),
    /integrity/,
  );
  assert.deepEqual(await inspectModel(manifest), { bytes: 0, cached: false });
});
test("cancelling before a download makes no network request", async () => {
  const manifest = await fixture(new Uint8Array(20)).manifest();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw Error("unexpected request");
  };
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(downloadModel(manifest, controller.signal, () => {}));
  assert.equal(calls, 0);
});
