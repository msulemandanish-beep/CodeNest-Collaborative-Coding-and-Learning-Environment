import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SourceTextModule, SyntheticModule, createContext } from "node:vm";

const source = await readFile(new URL("../client/src/ai/ai.js", import.meta.url), "utf8");
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
async function until(check) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise(setImmediate);
  }
  assert.fail("Lifecycle did not reach expected stage");
}
async function fixture({ cached = true, inspect, prepare, complete } = {}) {
  const counts = { downloads: 0, workers: 0, terminations: 0, preparations: 0 },
    timers = new Map(),
    storage = new Map();
  let timerId = 0;
  const manifest = { id: "test-model", total: 1000, files: [], gpuMB: 100, context: 512 };
  const engine = {
    chat: {
      completions: {
        create:
          complete || (() => Promise.resolve({ choices: [{ message: { content: "A useful hint." } }] })),
      },
    },
  };
  const context = createContext({
    URL,
    AbortController,
    DOMException,
    console,
    setTimeout: (fn, ms) => {
      timers.set(++timerId, { fn, ms });
      return timerId;
    },
    clearTimeout: (id) => timers.delete(id),
    navigator: {
      gpu: { requestAdapter: async () => ({ features: new Set(["shader-f16"]) }) },
      storage: { estimate: async () => ({ quota: 2000000000, usage: 0 }) },
    },
    localStorage: {
      getItem: (k) => storage.get(k) || null,
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    Worker: class {
      constructor() {
        counts.workers++;
      }
      terminate() {
        counts.terminations++;
      }
    },
  });
  const values = {
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot() },
    "./model-manifest.json": { default: manifest },
    "./model-download.js": {
      inspectModel: inspect || (() => Promise.resolve({ cached, bytes: cached ? 1000 : 0 })),
      downloadModel: async (_manifest, signal, onProgress) => {
        signal.throwIfAborted();
        counts.downloads++;
        onProgress(1000);
      },
    },
    "@mlc-ai/web-llm": {
      CreateWebWorkerMLCEngine: async () => {
        counts.preparations++;
        return prepare ? prepare(engine) : engine;
      },
    },
  };
  const modules = new Map();
  async function dependency(name) {
    if (!modules.has(name)) {
      const entries = values[name];
      assert.ok(entries, `Unexpected import: ${name}`);
      const m = new SyntheticModule(
        Object.keys(entries),
        function () {
          for (const [key, value] of Object.entries(entries)) this.setExport(key, value);
        },
        { context },
      );
      await m.link(() => {});
      await m.evaluate();
      modules.set(name, m);
    }
    return modules.get(name);
  }
  const module = new SourceTextModule(source, {
    context,
    initializeImportMeta: (meta) => {
      meta.url = "file:///test/ai.js";
    },
    importModuleDynamically: dependency,
  });
  await module.link(dependency);
  await module.evaluate();
  return { ai: module.namespace, counts, timers, engine };
}

test("cache inspection cancellation cannot restart a skipped tutor or download files", async () => {
  const inspection = deferred(),
    f = await fixture({ inspect: () => inspection.promise });
  f.ai.setAIPreference("enabled");
  const restoring = f.ai.restoreAI();
  f.ai.stopAI();
  f.ai.setAIPreference("skipped");
  inspection.resolve({ cached: true, bytes: 1000 });
  await restoring;
  assert.equal(f.ai.useAI().status, "off");
  assert.equal(f.counts.workers, 0);
  assert.equal(f.counts.downloads, 0);
});
test("cancel during device checking never proceeds to a download", async () => {
  const inspection = deferred(),
    f = await fixture({ cached: false, inspect: () => inspection.promise });
  const loading = f.ai.enableAI({ download: true });
  f.ai.stopAI();
  inspection.resolve({ cached: false, bytes: 0 });
  await loading;
  assert.equal(f.ai.useAI().status, "off");
  assert.equal(f.counts.downloads, 0);
  assert.equal(f.counts.workers, 0);
});
test("stopped initialization settles and a retry can load the same saved files", async () => {
  const preparation = deferred();
  let first = true;
  const f = await fixture({
    prepare: (engine) => {
      if (first) {
        first = false;
        return preparation.promise;
      }
      return engine;
    },
  });
  f.ai.setAIPreference("enabled");
  const loading = f.ai.restoreAI();
  await until(() => f.counts.workers === 1);
  f.ai.stopAI();
  await loading;
  await f.ai.restoreAI();
  assert.equal(f.ai.useAI().status, "ready");
  assert.equal(f.counts.workers, 2);
  assert.equal(f.counts.downloads, 0);
  preparation.resolve({
    chat: {
      completions: {
        create: () => {
          throw Error("stale engine");
        },
      },
    },
  });
  await new Promise(setImmediate);
  assert.equal(await f.ai.localCompletion([]), "A useful hint.");
});
test("room remount during inference preserves the active engine and response", async () => {
  const completion = deferred(),
    f = await fixture({ complete: () => completion.promise });
  await f.ai.enableAI();
  const response = f.ai.localCompletion([]);
  await Promise.all([f.ai.restoreAI(), f.ai.enableAI(), f.ai.restoreAI()]);
  assert.equal(f.ai.useAI().status, "thinking");
  assert.equal(f.counts.workers, 1);
  completion.resolve({ choices: [{ message: { content: "Still here." } }] });
  assert.equal(await response, "Still here.");
  assert.equal(f.ai.useAI().status, "ready");
});
test("explicit inference stop settles the caller and keeps the cache", async () => {
  const f = await fixture({ complete: () => new Promise(() => {}) });
  await f.ai.enableAI();
  const response = f.ai.localCompletion([]),
    rejected = assert.rejects(response, /stopped/i);
  f.ai.stopAI();
  await rejected;
  assert.equal(f.ai.useAI().status, "off");
  assert.equal(f.ai.useAI().cached, true);
  assert.equal(f.timers.size, 0);
  await f.ai.enableAI();
  assert.equal(f.counts.downloads, 0);
});
test("initialization timeout clears pending restore and permits a retry", async () => {
  let first = true;
  const f = await fixture({
    prepare: (engine) => {
      if (first) {
        first = false;
        return new Promise(() => {});
      }
      return engine;
    },
  });
  f.ai.setAIPreference("enabled");
  const loading = f.ai.restoreAI();
  await until(() => f.timers.size > 0);
  [...f.timers.values()].find((t) => t.ms === 180000).fn();
  await loading;
  assert.equal(f.ai.useAI().status, "error");
  await f.ai.restoreAI();
  assert.equal(f.ai.useAI().status, "ready");
  assert.equal(f.counts.downloads, 0);
});
test("graphics device failure does not leave a broken engine labelled ready", async () => {
  const f = await fixture({ complete: () => Promise.reject(Error("GPUDevice device was lost")) });
  await f.ai.enableAI();
  await assert.rejects(f.ai.localCompletion([]), /graphics device reset/);
  assert.equal(f.ai.useAI().status, "error");
  assert.equal(f.counts.terminations, 1);
  assert.equal(f.ai.useAI().cached, true);
});
test("without a saved enable choice cache inspection makes no inference or download", async () => {
  const f = await fixture();
  await f.ai.restoreAI();
  assert.equal(f.ai.useAI().status, "off");
  assert.equal(f.ai.useAI().cached, true);
  assert.equal(f.counts.workers, 0);
  assert.equal(f.counts.downloads, 0);
});

test("stopping during reference validation prevents a second generation attempt", async () => {
  const check = deferred(),
    controller = new AbortController();
  let calls = 0;
  const generated = {
    title: "Double a number",
    brief: "Return twice the integer supplied to solve.",
    starter_lines: ["def solve(n):", "    pass"],
    reference_lines: ["def solve(n):", "    return n * 2"],
    tests: [0, 1, 2].map((n) => ({ args_json: JSON.stringify([n]), expected_json: JSON.stringify(n * 2) })),
  };
  const context = createContext({ console });
  const ai = new SyntheticModule(
    ["localCompletion"],
    function () {
      this.setExport("localCompletion", async () => {
        calls++;
        return JSON.stringify(generated);
      });
    },
    { context },
  );
  const module = new SourceTextModule(
    await readFile(new URL("../client/src/ai/learning.js", import.meta.url), "utf8"),
    { context },
  );
  await module.link(() => ai);
  await module.evaluate();
  let running = false;
  const result = module.namespace.generateTask(
    { topic: "Numbers", difficulty: "Beginner", minutes: 5 },
    {
      run: () => {
        running = true;
        return check.promise;
      },
    },
    () => {},
    controller.signal,
  );
  await until(() => running);
  const rejected = assert.rejects(result, /Stopped by user/);
  controller.abort(Error("Stopped by user"));
  check.resolve({ type: "stopped" });
  await rejected;
  assert.equal(calls, 1);
});
test("stopping evaluation during Python checks prevents AI feedback and a report", async () => {
  const check = deferred(),
    controller = new AbortController();
  let calls = 0;
  const context = createContext({ console }),
    ai = new SyntheticModule(
      ["localCompletion"],
      function () {
        this.setExport("localCompletion", async () => {
          calls++;
          return "{}";
        });
      },
      { context },
    );
  const module = new SourceTextModule(
    await readFile(new URL("../client/src/ai/learning.js", import.meta.url), "utf8"),
    { context },
  );
  await module.link(() => ai);
  await module.evaluate();
  const result = module.namespace.evaluateTask(
    { brief: "Double", tests: [{ args: [1], expected: 2 }] },
    { "main.py": "def solve(n): return n*2" },
    { run: () => check.promise },
    () => {},
    controller.signal,
  );
  const rejected = assert.rejects(result, /Stopped by user/);
  controller.abort(Error("Stopped by user"));
  check.resolve({ type: "stopped" });
  await rejected;
  assert.equal(calls, 0);
});

test("a model claiming successful tests cannot override measured failures or award robustness", async () => {
  const context = createContext({ console }),
    ai = new SyntheticModule(
      ["localCompletion"],
      function () {
        this.setExport("localCompletion", async () =>
          JSON.stringify({
            summary: "The test case passes and the function works as expected.",
            readability: 2,
            robustness: 2,
            comments: [],
          }),
        );
      },
      { context },
    );
  const module = new SourceTextModule(
    await readFile(new URL("../client/src/ai/learning.js", import.meta.url), "utf8"),
    { context },
  );
  await module.link(() => ai);
  await module.evaluate();
  const report = await module.namespace.evaluateTask(
    { brief: "Double", tests: [{ args: [1], expected: 2 }] },
    { "main.py": "def solve(n): pass" },
    { run: async () => ({ type: "done", checks: [{ passed: false, actual: "None", expected: "2" }] }) },
    () => {},
  );
  assert.equal(report.correctness, 0);
  assert.equal(report.robustness, 0);
  assert.equal(report.score, 2);
  assert.match(report.summary, /passed 0 of 1/);
  assert.doesNotMatch(report.summary, /works as expected/);
});
test("stalled q4f32 model without shader-f16 falls back to SmolLM2 and skips q4f16", async () => {
  const tried = [],
    timers = new Map(),
    workers = [];
  let timerId = 0;
  const engine = {
    chat: { completions: { create: async () => ({ choices: [{ message: { content: "ok" } }] }) } },
  };
  const context = createContext({
    URL,
    AbortController,
    DOMException,
    console,
    Date,
    setTimeout: (fn, ms) => {
      timers.set(++timerId, { fn, ms });
      return timerId;
    },
    clearTimeout: (id) => timers.delete(id),
    navigator: {
      gpu: {
        requestAdapter: async () => ({ features: new Set(), requestDevice: async () => ({ destroy() {} }) }),
      },
      storage: { estimate: async () => ({ quota: 2000000000, usage: 0 }) },
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    Worker: class {
      constructor() {
        workers.push(this);
      }
      terminate() {}
    },
  });
  const values = {
    react: { useSyncExternalStore: (_subscribe, snapshot) => snapshot() },
    "./model-manifest.json": {
      default: {
        id: "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC",
        total: 1000,
        files: [],
        gpuMB: 100,
        context: 512,
      },
    },
    "./model-download.js": { inspectModel: async () => ({ cached: false, bytes: 0 }) },
    "@mlc-ai/web-llm": {
      prebuiltAppConfig: {
        model_list: [
          { model_id: "Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC", vram_required_MB: 944 },
          { model_id: "Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC", vram_required_MB: 1060 },
          { model_id: "SmolLM2-360M-Instruct-q4f32_1-MLC", vram_required_MB: 579 },
        ],
      },
      CreateWebWorkerMLCEngine: async (_w, modelId) => {
        tried.push(modelId);
        if (modelId === "Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC") return new Promise(() => {});
        return engine;
      },
    },
  };
  const modules = new Map();
  async function dependency(name) {
    if (!modules.has(name)) {
      const entries = values[name];
      const m = new SyntheticModule(
        Object.keys(entries),
        function () {
          for (const [k, v] of Object.entries(entries)) this.setExport(k, v);
        },
        { context },
      );
      await m.link(() => {});
      await m.evaluate();
      modules.set(name, m);
    }
    return modules.get(name);
  }
  const module = new SourceTextModule(source, {
    context,
    initializeImportMeta: (meta) => {
      meta.url = "file:///test/ai.js";
    },
    importModuleDynamically: dependency,
  });
  await module.link(dependency);
  await module.evaluate();
  const loading = module.namespace.enableAI({ download: true });
  await until(() => tried.length === 1);
  // Trigger worker error on first model or stall timer; let's trigger worker error to test immediate failover
  workers[0].onerror({ message: "Worker crashed" });
  await loading;
  assert.deepEqual(tried, ["Qwen2.5-Coder-0.5B-Instruct-q4f32_1-MLC", "SmolLM2-360M-Instruct-q4f32_1-MLC"]);
  assert.equal(module.namespace.useAI().status, "ready");
  assert.equal(module.namespace.useAI().model, "SmolLM2-360M-Instruct-q4f32_1-MLC");
});

test("localCompletion streams tokens and does not truncate structured maxTokens to 128", async () => {
  let seenReq;
  const streamed = [];
  async function* chunks() {
    yield { choices: [{ delta: { content: "Hey " } }] };
    yield { choices: [{ delta: { content: "friend!" } }] };
  }
  const f = await fixture({
    complete: (req) => {
      seenReq = req;
      return Promise.resolve(
        req.response_format ? { choices: [{ message: { content: '{"ok":true}' } }] } : chunks(),
      );
    },
  });
  await f.ai.enableAI();
  const chatReply = await f.ai.localCompletion([{ role: "user", content: "hi" }], {
    maxTokens: 240,
    onToken: (v) => streamed.push(v),
  });
  assert.equal(chatReply, "Hey friend!");
  assert.deepEqual(streamed, ["Hey ", "Hey friend!"]);
  assert.equal(seenReq.max_tokens, 240);
  await f.ai.localCompletion([{ role: "user", content: "task" }], {
    maxTokens: 760,
    schema: { type: "object" },
  });
  assert.equal(seenReq.max_tokens, 760);
});

test("generateTask avoids repeated titles and uses selected topic, difficulty, and minutes", async () => {
  const prompts = [];
  let call = 0;
  const dup = {
    title: "Count vowels",
    brief: "Count vowels in a given text string and return the count.",
    starter_lines: ["def solve(text):", "    pass"],
    reference_lines: ["def solve(text):", '    return sum(1 for c in text if c in "aeiou")'],
    tests: ["a", "bc", "ae"].map((s) => ({
      args_json: JSON.stringify([s]),
      expected_json: JSON.stringify(s.replace(/[^aeiou]/g, "").length),
    })),
  };
  const fresh = {
    title: "Reverse each word",
    brief: "Reverse every word in a sentence while keeping word order intact.",
    starter_lines: ["def solve(text):", "    pass"],
    reference_lines: ["def solve(text):", '    return " ".join(w[::-1] for w in text.split(" "))'],
    tests: ["hi", "ab cd", ""].map((s) => ({
      args_json: JSON.stringify([s]),
      expected_json: JSON.stringify(
        s
          .split(" ")
          .map((w) => [...w].reverse().join(""))
          .join(" "),
      ),
    })),
  };
  const context = createContext({ console });
  const ai = new SyntheticModule(
    ["localCompletion"],
    function () {
      this.setExport("localCompletion", async (msgs) => {
        prompts.push(msgs[1].content);
        call++;
        return JSON.stringify(call === 1 ? dup : fresh);
      });
    },
    { context },
  );
  const module = new SourceTextModule(
    await readFile(new URL("../client/src/ai/learning.js", import.meta.url), "utf8"),
    { context },
  );
  await module.link(() => ai);
  await module.evaluate();
  const task = await module.namespace.generateTask(
    {
      topic: "Strings and text formatting",
      difficulty: "Intermediate",
      minutes: 45,
      avoidTitles: ["Count vowels"],
    },
    { run: async (_code, tests) => ({ type: "done", checks: tests.map(() => ({ passed: true })) }) },
    () => {},
  );
  assert.equal(call, 2);
  assert.equal(task.title, "Reverse each word");
  assert.equal(task.difficulty, "Intermediate");
  assert.equal(task.minutes, 45);
  assert.match(prompts[0], /Strings and text formatting/);
  assert.match(prompts[0], /Intermediate/);
  assert.match(prompts[0], /45 min/);
  assert.match(prompts[1], /Repeated a previous task title/i);
});
