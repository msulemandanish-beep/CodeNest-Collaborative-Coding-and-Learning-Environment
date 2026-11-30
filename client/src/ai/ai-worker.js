import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const nativeFetch = self.fetch.bind(self);
let totalLoaded = 0,
  lastPosted = 0;
function reportBytes(force = false) {
  const now = Date.now();
  if (!force && now - lastPosted < 250) return;
  lastPosted = now;
  const mb = (totalLoaded / 1000000).toFixed(1);
  self.postMessage({
    kind: "initProgressCallback",
    content: { progress: -1, cnLoaded: totalLoaded, text: `Downloading model (${mb} MB)…` },
  });
}
function trackResponse(response) {
  if (!response.ok || !response.body) return response;
  const reader = response.body.getReader();
  const stream = new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          reportBytes(true);
          controller.close();
          return;
        }
        totalLoaded += value.byteLength;
        reportBytes(false);
        controller.enqueue(value);
      } catch (error) {
        controller.error(error);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(stream, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}
self.fetch = async (input, init) => {
  const response = await nativeFetch(input, init);
  const url = typeof input === "string" ? input : input?.url || "";
  return url.startsWith("https://") ? trackResponse(response) : response;
};
const nativeCacheAdd = self.Cache?.prototype?.add;
if (nativeCacheAdd) {
  self.Cache.prototype.add = async function (request) {
    const req = request instanceof Request ? request : new Request(request);
    if (!(req.url || "").startsWith("https://")) return nativeCacheAdd.call(this, request);
    const response = await nativeFetch(req);
    if (!response.ok) throw new TypeError(`Request failed with status ${response.status}`);
    return this.put(req, trackResponse(response));
  };
}

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (e) => {
  if (e.data?.kind === "reload") {
    totalLoaded = 0;
    lastPosted = 0;
  }
  handler.onmessage(e);
};
