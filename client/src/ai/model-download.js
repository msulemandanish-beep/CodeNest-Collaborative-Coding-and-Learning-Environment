const PART_SIZE = 8 * 1024 * 1024,
  PART_CACHE = "codenest/model-parts-v1";
const partUrl = (file, offset) =>
  new URL(`/__codenest_model_parts/${file.sha256}/${offset}`, location.origin).href;
const hash = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
export async function inspectModel(manifest) {
  let bytes = 0,
    complete = 0;
  const parts = await caches.open(PART_CACHE);
  for (const file of manifest.files) {
    const response = await (await caches.open(file.cache)).match(file.url);
    if (response?.headers.get("x-codenest-sha256") === file.sha256) {
      bytes += file.bytes;
      complete += file.bytes;
      continue;
    }
    for (let offset = 0; offset < file.bytes; offset += PART_SIZE) {
      const cached = await parts.match(partUrl(file, offset));
      if (Number(cached?.headers.get("Content-Length")) === Math.min(PART_SIZE, file.bytes - offset))
        bytes += Math.min(PART_SIZE, file.bytes - offset);
    }
  }
  return { bytes, cached: complete === manifest.total };
}
export async function downloadModel(manifest, signal, onProgress) {
  const parts = await caches.open(PART_CACHE);
  let complete = 0;
  for (const file of manifest.files) {
    signal.throwIfAborted();
    const cache = await caches.open(file.cache),
      saved = await cache.match(file.url);
    if (saved?.headers.get("x-codenest-sha256") === file.sha256) {
      complete += file.bytes;
      onProgress(complete);
      continue;
    }
    const bytes = new Uint8Array(file.bytes);
    for (let offset = 0; offset < file.bytes; offset += PART_SIZE) {
      signal.throwIfAborted();
      const size = Math.min(PART_SIZE, file.bytes - offset),
        url = partUrl(file, offset),
        savedPart = await parts.match(url);
      if (Number(savedPart?.headers.get("Content-Length")) === size) {
        bytes.set(new Uint8Array(await savedPart.arrayBuffer()), offset);
        onProgress(complete + offset + size);
        continue;
      }
      const timeout = AbortSignal.timeout(90000),
        requestSignal = AbortSignal.any([signal, timeout]);
      const response = await fetch(file.url, {
        signal: requestSignal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        headers: { Range: `bytes=${offset}-${offset + size - 1}` },
      });
      const range = response.headers.get("Content-Range");
      if (
        !response.body ||
        !(response.status === 206 || (response.status === 200 && offset === 0 && size === file.bytes)) ||
        (range && range !== `bytes ${offset}-${offset + size - 1}/${file.bytes}`)
      )
        throw Error("The model host could not resume this file. Saved portions are kept; retry later.");
      const reader = response.body.getReader();
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (received + value.byteLength > size) {
          await reader.cancel();
          throw Error("The model host returned an unexpected file range.");
        }
        bytes.set(value, offset + received);
        received += value.byteLength;
        onProgress(complete + offset + received);
      }
      if (received !== size)
        throw Error("A model download was interrupted. Retry to resume the missing portion.");
      await parts.put(
        url,
        new Response(bytes.slice(offset, offset + size), { headers: { "Content-Length": String(size) } }),
      );
    }
    if ((await hash(bytes)) !== file.sha256) {
      for (let offset = 0; offset < file.bytes; offset += PART_SIZE)
        await parts.delete(partUrl(file, offset));
      throw Error(
        "A downloaded file failed its integrity check. Retry to repair this file. Other verified files are kept.",
      );
    }
    await cache.put(
      file.url,
      new Response(bytes, {
        headers: {
          "Content-Type": file.url.endsWith(".json") ? "application/json" : "application/octet-stream",
          "Content-Length": String(file.bytes),
          "x-codenest-sha256": file.sha256,
        },
      }),
    );
    for (let offset = 0; offset < file.bytes; offset += PART_SIZE) await parts.delete(partUrl(file, offset));
    complete += file.bytes;
    onProgress(complete);
  }
  try {
    await navigator.storage?.persist();
  } catch {}
}
