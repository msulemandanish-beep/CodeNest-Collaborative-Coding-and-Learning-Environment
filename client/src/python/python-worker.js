// Serialized into an opaque-origin worker with connect-src 'none'.
// Only runtime bytes, learner code and practice cases cross this boundary.
export function pythonWorker() {
  self.onunhandledrejection = (e) => {
    self.postMessage({
      type: "error",
      text: String(e.reason?.message || e.reason || "Python failed to initialize").slice(-2000),
    });
  };
  self.onmessage = async (e) => {
    const { assets, code, files, tests } = e.data;
    self.onmessage = null;
    const nativeFetch = self.fetch.bind(self),
      nativeImport = self.importScripts.bind(self);
    const memory = new Map(assets),
      decoder = new TextDecoder();
    let size = 0,
      messages = 0;
    const output = (text, kind) => {
      text = String(text);
      size += new TextEncoder().encode(text).byteLength;
      if (size > 32000 || ++messages > 200) throw new Error("Output limit reached (32 KB / 200 messages).");
      self.postMessage({ type: "output", kind, text: text.slice(0, 8000) });
    };
    try {
      const prefix = "https://runtime.invalid/";
      self.fetch = (input, opts) => {
        const url = input instanceof Request ? input.url : String(input);
        const name = url?.startsWith(prefix) ? url.slice(prefix.length) : null;
        if (memory.has(name))
          return Promise.resolve(
            new Response(memory.get(name).slice(0), {
              headers: {
                "Content-Type": name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream",
              },
            }),
          );
        return nativeFetch(input, opts);
      };
      self.importScripts = (...urls) => {
        for (const url of urls) {
          const name = url.startsWith(prefix) ? url.slice(prefix.length) : null;
          if (!memory.has(name)) throw new Error("External scripts are disabled.");
          const blob = URL.createObjectURL(new Blob([memory.get(name)], { type: "text/javascript" }));
          try {
            nativeImport(blob);
          } finally {
            URL.revokeObjectURL(blob);
          }
        }
      };
      self.importScripts(prefix + "pyodide.js");
      const py = await self.loadPyodide({
        indexURL: prefix,
        stdout: (s) => output(s, "out"),
        stderr: (s) => output(s, "err"),
      });
      self.fetch = nativeFetch;
      self.importScripts = () => {
        throw new Error("External scripts are disabled.");
      };
      memory.clear();
      self.postMessage({ type: "ready" });
      py.setStdin({
        stdin: () => {
          throw new Error("Use function arguments; interactive input is unavailable.");
        },
      });
      py.setStdout({
        write: (b) => {
          output(decoder.decode(b), "out");
          return b.length;
        },
      });
      py.setStderr({
        write: (b) => {
          output(decoder.decode(b), "err");
          return b.length;
        },
      });
      if (files)
        for (const [name, source] of Object.entries(files)) {
          if (!["main.py", "utils.py", "test.py"].includes(name) || typeof source !== "string")
            throw new Error("Invalid Python file");
          py.FS.writeFile("/home/pyodide/" + name, source, { encoding: "utf8" });
        }
      const start = performance.now();
      await py.runPythonAsync(code);
      let checks = [];
      if (tests?.length) {
        py.globals.set("__cn_cases_json", JSON.stringify(tests));
        const result = await py.runPythonAsync(`
import json as __cn_json
import copy as __cn_copy
__cn_results = []
for __cn_case in __cn_json.loads(__cn_cases_json):
    __cn_args = __cn_copy.deepcopy(__cn_case['args'])
    try:
        __cn_actual = solve(*__cn_args)
        __cn_expected = __cn_case['expected']
        __cn_ok = (__cn_actual == __cn_expected and type(__cn_actual) is type(__cn_expected))
        if __cn_case.get('unchanged'):
            __cn_ok = __cn_ok and (__cn_args == __cn_case['args'])
        __cn_results.append({'passed': bool(__cn_ok), 'actual': repr(__cn_actual)[:300], 'expected': repr(__cn_expected)[:300]})
    except Exception as __cn_error:
        __cn_results.append({'passed': False, 'actual': str(__cn_error)[:300], 'expected': repr(__cn_case['expected'])[:300]})
__cn_json.dumps(__cn_results)
`);
        checks = JSON.parse(result);
      }
      self.postMessage({ type: "done", checks, ms: Math.round(performance.now() - start) });
    } catch (error) {
      self.postMessage({ type: "error", text: String(error.message || error).slice(-2000) });
    }
  };
}
