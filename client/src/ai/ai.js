import { useSyncExternalStore } from "react";
import manifest from "./model-manifest.json";
import { inspectModel } from "./model-download.js";
export { manifest };
const PREFERENCE = "codenest-local-ai-v1";
let state = {
    status: "off",
    bytes: 0,
    total: manifest.total,
    progress: 0,
    message: "",
    cached: false,
    inspected: false,
    mock: false,
    model: "Compatible local model",
    gpuMB: 0,
  },
  engine,
  worker,
  controller,
  epoch = 0,
  initializing,
  inspection,
  restoring,
  cancelInference;
const listeners = new Set();
const notify = (patch) => {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
};
const MODEL_IDS = [
  "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
  "Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC",
  "SmolLM2-360M-Instruct-q4f32_1-MLC",
];
const MODEL_BYTES = {
  "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC": manifest.total,
  "Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC": 580000000,
  "SmolLM2-360M-Instruct-q4f32_1-MLC": 350000000,
};
const expectedBytes = (id) => MODEL_BYTES[id] || manifest.total;
export const useAI = () =>
  useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => state,
  );
export function aiPreference() {
  try {
    return localStorage.getItem(PREFERENCE);
  } catch {
    return null;
  }
}
export function setAIPreference(value) {
  try {
    if (value) localStorage.setItem(PREFERENCE, value);
    else localStorage.removeItem(PREFERENCE);
  } catch {}
}
export async function cachedModel({ force = false } = {}) {
  if (!force && state.inspected) return state.cached;
  if (inspection) return inspection;
  inspection = inspectModel(manifest)
    .then((result) => {
      notify({
        ...result,
        progress: Math.max(0, Math.min(1, (result.bytes || 0) / manifest.total)),
        inspected: true,
      });
      return result.cached;
    })
    .finally(() => {
      inspection = null;
    });
  return inspection;
}
export async function capability() {
  if (!navigator.gpu)
    throw Error(
      "This browser does not support WebGPU. Use a compatible desktop Chrome or Edge browser, or continue with reviewed missions.",
    );
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) throw Error("This browser could not access a WebGPU device.");
  if (typeof adapter.requestDevice === "function") {
    let timer;
    const device = await Promise.race([
      adapter.requestDevice(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(Error("This browser’s WebGPU device did not respond in time.")),
          10000,
        );
      }),
    ]).finally(() => clearTimeout(timer));
    if (!device) throw Error("This browser could not create a WebGPU device.");
    device.destroy?.();
  }
  const estimate = await navigator.storage?.estimate();
  if (estimate?.quota && estimate.quota - (estimate.usage || 0) < manifest.total - state.bytes + 128000000)
    throw Error(
      `This browser needs more free storage. Allow approximately ${Math.ceil((manifest.total + 128000000) / 1000000)} MB for the tutor.`,
    );
  return adapter;
}
function friendly(error) {
  const message = String(error?.message || error);
  if (/device lost|GPUDevice|device was lost/i.test(message))
    return "The graphics device reset while running the tutor. Reload the saved tutor and retry, or use reviewed hints.";
  if (/out of memory|memory allocation|OOM/i.test(message))
    return "This device ran out of graphics memory. Close other graphics-heavy tabs, retry once, or use reviewed hints.";
  if (/failed to fetch|networkerror|load failed/i.test(message))
    return "The model download could not reach its host. Check the internet connection, firewall or VPN, then retry.";
  return message.slice(0, 300);
}
function mockReply(schema) {
  if (schema?.properties?.title)
    return JSON.stringify({
      title: "Double a number",
      brief: "Write solve(n) to return twice the integer n.",
      starter_lines: ["def solve(n):", "    pass"],
      reference_lines: [
        "def solve(n):",
        "    total = 0",
        "    for _ in range(2):",
        "        total += n",
        "    return total",
      ],
      tests: [
        { args_json: "[0]", expected_json: "0" },
        { args_json: "[2]", expected_json: "4" },
        { args_json: "[-3]", expected_json: "-6" },
      ],
    });
  if (schema?.properties?.readability)
    return JSON.stringify({
      readability: 1,
      robustness: 1,
      summary: "Demo guidance is active because local AI is unavailable.",
      comments: [],
    });
  return "Local AI is unavailable on this device. Try one small change, run the code, and compare the result with what you expected.";
}
function chooseModels(prebuiltAppConfig, adapter) {
  const models = new Map(prebuiltAppConfig.model_list.map((model) => [model.model_id, model]));
  const ids = adapter.features.has("shader-f16") ? [...MODEL_IDS, manifest.id] : MODEL_IDS.slice(1),
    seen = new Set(),
    selected = [];
  for (const id of ids) {
    const model = models.get(id);
    if (model && !seen.has(model.model_id)) {
      seen.add(model.model_id);
      selected.push(model);
    }
  }
  if (!selected.length && models.has(manifest.id)) selected.push(models.get(manifest.id));
  console.info(
    "CodeNest local AI candidates:",
    selected.map((model) => model.model_id),
  );
  return selected;
}
function loadModelAttempt(promise, signal, modelId, worker, getActivity) {
  let timer;
  const workerError = new Promise((_, reject) => {
    if (!worker) return;
    worker.onerror = (event) => reject(Error(event?.message || `${modelId} worker failed to start.`));
    worker.onmessageerror = () => reject(Error(`${modelId} worker message could not be decoded.`));
  });
  const stalled = new Promise((_, reject) => {
    const check = () => {
      const { started, lastAt } = getActivity();
      const limit = started ? 60000 : 25000,
        elapsed = Date.now() - lastAt;
      if (elapsed >= limit) {
        reject(
          Error(
            `${modelId} did not ${started ? "finish downloading" : "begin downloading"}. Trying a compatible fallback…`,
          ),
        );
        return;
      }
      timer = setTimeout(check, Math.max(1000, limit - elapsed));
    };
    timer = setTimeout(check, 25000);
  });
  return Promise.race([abortable(promise, signal), workerError, stalled]).finally(() => clearTimeout(timer));
}
async function createEngine(signal, attempt, onActivity) {
  const { CreateWebWorkerMLCEngine, prebuiltAppConfig } = await import("@mlc-ai/web-llm");
  const appConfig = prebuiltAppConfig || {
    model_list: [
      {
        model: manifest.base,
        model_id: manifest.id,
        model_lib: manifest.wasm,
        required_features: ["shader-f16"],
        vram_required_MB: manifest.gpuMB,
        overrides: { context_window_size: manifest.context },
      },
    ],
  };
  const adapter = await capability(),
    candidates = chooseModels(appConfig, adapter);
  if (!candidates.length) throw Error("No compatible local AI model is available in this WebLLM version.");
  let lastError;
  for (const model of candidates) {
    try {
      let started = false,
        lastAt = Date.now(),
        maxProgress = 0;
      const estTotal = expectedBytes(model.model_id);
      worker?.terminate();
      worker = new Worker(new URL("./ai-worker.js", import.meta.url), { type: "module" });
      notify({
        status: "loading",
        message: `Connecting to download ${model.model_id}…`,
        model: model.model_id,
        gpuMB: model.vram_required_MB || 0,
        bytes: 0,
        total: estTotal,
        progress: 0,
        cached: false,
      });
      console.info("CodeNest loading local AI:", model.model_id);
      return await loadModelAttempt(
        CreateWebWorkerMLCEngine(
          worker,
          model.model_id,
          {
            appConfig: { ...appConfig, cacheBackend: "cache" },
            initProgressCallback: (report) => {
              if (attempt !== epoch) return;
              lastAt = Date.now();
              onActivity?.();
              if (report.progress === -1 && report.cnLoaded > 0) {
                started = true;
                const progress = Math.max(maxProgress, Math.min(0.95, report.cnLoaded / estTotal));
                maxProgress = progress;
                notify({
                  status: "downloading",
                  message: report.text,
                  progress,
                  bytes: Math.min(estTotal, report.cnLoaded),
                  total: estTotal,
                });
                return;
              }
              const raw = Math.max(0, Math.min(1, Number(report.progress) || 0));
              if (raw > 0) started = true;
              const progress = raw === 1 ? 1 : Math.max(maxProgress, raw);
              maxProgress = progress;
              const fetching = progress > 0 || /fetch params/i.test(report.text || "");
              const message =
                raw === 0 && maxProgress > 0
                  ? state.message
                  : /start to fetch params/i.test(report.text || "")
                    ? "Downloading model files…"
                    : report.text;
              notify({
                status: progress < 1 && fetching ? "downloading" : "loading",
                message,
                progress,
                bytes: Math.max(state.bytes || 0, Math.round(estTotal * progress)),
                total: estTotal,
              });
            },
            logLevel: "ERROR",
          },
          { context_window_size: 2048 },
        ),
        signal,
        model.model_id,
        worker,
        () => ({ started, lastAt }),
      );
    } catch (error) {
      lastError = error;
      console.error(`CodeNest model failed: ${model.model_id}`, error);
      worker?.terminate();
      worker = null;
    }
  }
  throw lastError || Error("No local AI model could be loaded.");
}
export function stopAI(message = "Local AI stopped. Completed downloads are kept.") {
  epoch++;
  controller?.abort();
  worker?.terminate();
  worker = null;
  engine = null;
  initializing = null;
  restoring = null;
  const reject = cancelInference;
  cancelInference = null;
  reject?.(Error(message));
  notify({ status: "off", message });
}
function abortable(promise, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
  });
  return Promise.race([promise, cancelled]).finally(() => signal.removeEventListener("abort", abort));
}
export function enableAI({ download = false, remember = true } = {}) {
  if (["ready", "thinking"].includes(state.status)) return Promise.resolve();
  if (initializing) return initializing;
  if (remember) setAIPreference("enabled");
  const attempt = ++epoch;
  controller = new AbortController();
  const signal = controller.signal;
  initializing = (async () => {
    try {
      notify({ status: "checking", message: "Checking this device…", mock: false });
      await abortable(cachedModel({ force: true }), signal);
      signal.throwIfAborted();
      await abortable(capability(), signal);
      signal.throwIfAborted();
      if (attempt !== epoch) return;
      notify({ status: "loading", message: "Preparing your local tutor…" });
      let lastActivity = 0,
        timer;
      const armTimer = (ms) => {
        timer = setTimeout(() => {
          if (attempt !== epoch) return;
          if (lastActivity && Date.now() - lastActivity < 60000) {
            armTimer(60000);
            return;
          }
          stopAI();
          notify({
            status: "error",
            message: "The device took too long to prepare the tutor. Saved files remain available.",
          });
        }, ms);
      };
      armTimer(180000);
      let loaded;
      try {
        loaded = await createEngine(signal, attempt, () => {
          lastActivity = Date.now();
        });
      } finally {
        clearTimeout(timer);
      }
      if (attempt !== epoch) return;
      engine = loaded;
      notify({
        status: "ready",
        message: "Ready · runs on this device",
        cached: true,
        bytes: state.total || manifest.total,
        progress: 1,
      });
    } catch (error) {
      console.error("CodeNest local AI load failed:", error);
      if (attempt === epoch) {
        worker?.terminate();
        engine = null;
        worker = null;
        notify({
          status: "ready",
          mock: true,
          message: `${error.name === "AbortError" ? "Local AI was stopped." : friendly(error)} Using demo guidance instead.`,
        });
      }
    } finally {
      if (attempt === epoch) initializing = null;
    }
  })();
  return initializing;
}
export function restoreAI() {
  if (["ready", "thinking"].includes(state.status) || initializing)
    return initializing || Promise.resolve(true);
  if (restoring) return restoring;
  const attempt = epoch;
  const operation = (async () => {
    const preferred = aiPreference() === "enabled";
    notify({ status: "checking", message: "Checking this browser for your saved tutor…" });
    try {
      const cached = await cachedModel();
      if (attempt !== epoch) return false;
      if (preferred) await enableAI({ download: !cached, remember: false });
      else
        notify({
          status: "off",
          message: cached
            ? "Tutor download found in this browser."
            : "Local AI has not been downloaded in this browser.",
        });
      return cached;
    } catch (error) {
      if (attempt === epoch)
        notify({
          status: "error",
          inspected: true,
          message:
            "This browser could not inspect its saved tutor. You can retry setup or continue with reviewed hints.",
        });
      return false;
    } finally {
      if (restoring === operation) restoring = null;
    }
  })();
  restoring = operation;
  return operation;
}
export async function generateReply(
  prompt,
  { maxTokens = 280, temperature = 0.65, topP = 0.9, repetitionPenalty = 1.06, schema, onToken } = {},
) {
  if (state.mock) {
    const value = mockReply(schema);
    onToken?.(value);
    return value;
  }
  if (!engine || state.status !== "ready") throw Error("Load local AI before continuing.");
  const attempt = epoch;
  notify({ status: "thinking" });
  let timer, rejectCurrent;
  try {
    const cancelled = new Promise((_, reject) => {
      rejectCurrent = reject;
      cancelInference = reject;
    });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        if (attempt === epoch) {
          const message =
            "Local AI took too long. Its saved files are safe; reload the tutor and retry, or use reviewed hints.";
          stopAI(message);
          reject(Error(message));
        }
      }, 120000);
    });
    const response = await Promise.race([
      engine.chat.completions.create({
        messages: Array.isArray(prompt) ? prompt : [{ role: "user", content: String(prompt) }],
        max_tokens: Math.max(1, Math.min(maxTokens, schema ? 1200 : 420)),
        temperature,
        top_p: topP,
        repetition_penalty: repetitionPenalty,
        stream: true,
        ...(schema ? { response_format: { type: "json_object", schema: '{"type":"object"}' } } : {}),
      }),
      timeout,
      cancelled,
    ]);
    if (attempt !== epoch) throw Error("Local AI was stopped.");
    let value = "";
    if (response?.[Symbol.asyncIterator]) {
      for await (const chunk of response) {
        if (attempt !== epoch) throw Error("Local AI was stopped.");
        const delta = chunk.choices?.[0]?.delta?.content || "";
        if (delta) {
          value += delta;
          onToken?.(value);
        }
      }
    } else {
      value = response.choices?.[0]?.message?.content || "";
      if (value) onToken?.(value);
    }
    if (!value) throw Error("The tutor returned an empty answer. Try again.");
    return value;
  } catch (error) {
    const message = friendly(error);
    if (
      attempt === epoch &&
      /device lost|GPUDevice|device was lost|out of memory|memory allocation|OOM/i.test(
        String(error?.message || error),
      )
    ) {
      stopAI(message);
      notify({ status: "error", message });
    }
    throw Error(message);
  } finally {
    clearTimeout(timer);
    if (cancelInference === rejectCurrent) cancelInference = null;
    if (attempt === epoch) notify({ status: "ready", message: "Ready · runs on this device" });
  }
}
export function localCompletion(messages, options) {
  return generateReply(messages, options);
}
