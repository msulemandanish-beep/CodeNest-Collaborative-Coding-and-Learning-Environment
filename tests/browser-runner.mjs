import { missions } from "/shared/missions.mjs";
import { createRunner } from "/client/src/python/runner.js";
const results = [],
  list = document.querySelector("#results"),
  status = document.querySelector("#status");
let stopped = false,
  stopWhenReady = false,
  readyAt = 0;
const runtimeMessages = [];
const runner = createRunner((e) => {
  if (e.type === "loading") runtimeMessages.length = 0;
  if (e.type === "ready" && stopWhenReady) {
    readyAt = performance.now();
    setTimeout(() => runner.stop(), 100);
  }
  if (e.type === "error" || e.type === "output") {
    runtimeMessages.push(e.text);
    document.querySelector("#details").textContent = runtimeMessages.join("\n");
  }
});
function record(name, passed, detail = "") {
  results.push({ name, passed, detail });
  const li = document.createElement("li");
  li.textContent = `${passed ? "PASS" : "FAIL"} · ${name}${detail ? " · " + detail : ""}`;
  list.appendChild(li);
}
document.querySelector("#stop").onclick = () => {
  stopped = true;
  runner.stop();
};
document.querySelector("#run").onclick = async () => {
  stopped = false;
  results.length = 0;
  list.textContent = "";
  document.querySelector("#run").disabled = true;
  try {
    for (const m of missions) {
      if (stopped) break;
      status.textContent = `Checking mission ${m.id}: ${m.title}`;
      for (const [label, task] of [
        ["shared", m],
        ["individual", m.check],
      ]) {
        const correct = await runner.run(task.solution, task.tests);
        record(
          `${m.id} ${label} reference`,
          correct.type === "done" &&
            correct.checks.length === task.tests.length &&
            correct.checks.every((c) => c.passed),
          correct.type === "done" ? "" : runtimeMessages.join("\n"),
        );
        if (correct.type !== "done")
          throw new Error("Reference runner did not finish; stopping remaining checks.");
        if (stopped) break;
        const broken = await runner.run(task.starter, task.tests);
        record(
          `${m.id} ${label} detects bug`,
          broken.type === "error" || (broken.type === "done" && broken.checks.some((c) => !c.passed)),
          broken.text || "",
        );
      }
    }
    if (!stopped) {
      const probes = [
        [
          "network access blocked",
          `import js\nasync def solve():\n    try:\n        await js.fetch('${location.origin}/probe-private')\n        return False\n    except Exception:\n        return True\nassert await solve()\n`,
        ],
        [
          "WebSocket access blocked",
          `import js, asyncio\nfrom pyodide.ffi import JsException\nblocked = False\ntry:\n    socket = js.WebSocket.new('ws://${location.host}/probe-private')\n    await asyncio.sleep(0.2)\n    blocked = socket.readyState == js.WebSocket.CLOSED\nexcept JsException:\n    blocked = True\nassert blocked\n`,
        ],
        [
          "app storage inaccessible",
          `import js\nfrom pyodide.ffi import JsException\nblocked = False\ntry:\n    js.indexedDB.open('codenest-probe')\nexcept JsException:\n    blocked = True\nassert blocked\nassert not hasattr(js, 'document')\nassert not hasattr(js, 'localStorage')\n`,
        ],
      ];
      for (const [name, code] of probes) {
        status.textContent = name;
        const r = await runner.run(code);
        record(name, r.type === "done", r.text || "");
      }
      const files = {
        "main.py": "from utils import double\ndef solve(n):\n    return double(n)\n",
        "utils.py": "def double(n):\n    return n * 2\n",
        "test.py": "from utils import double\nassert double(3) == 6\n",
      };
      const multi = await runner.run(files, [{ args: [7], expected: 14 }]);
      record("three-file imports and checks", multi.type === "done" && multi.checks[0]?.passed);
      const alternate = await runner.run(files, [], "test.py");
      record("selected test.py entry executes", alternate.type === "done");
      let pathBlocked = false;
      try {
        await runner.run({ "../escape.py": "print(1)" });
      } catch {
        pathBlocked = true;
      }
      record("arbitrary file paths rejected", pathBlocked);
      status.textContent = "Checking infinite loop timeout";
      let start = performance.now();
      const loop = await runner.run("while True:\n    pass");
      record("infinite loop terminated", !!loop.error && performance.now() - start < 20000);
      status.textContent = "Checking runtime deadline cannot be extended";
      start = performance.now();
      const forgedReady = await runner.run(
        'import js, asyncio\nfrom pyodide.ffi import to_js\nwhile True:\n    js.postMessage(to_js({"type":"ready"}, dict_converter=js.Object.fromEntries))\n    await asyncio.sleep(0.1)\n',
      );
      record(
        "repeated ready messages cannot extend runtime",
        forgedReady.type === "error" && performance.now() - start < 20000,
      );
      status.textContent = "Checking output limit";
      const flood = await runner.run('for i in range(100000):\n    print("x" * 1000)');
      record("output flooding terminated", flood.type === "error" || !!flood.error);
      status.textContent = "Checking recovery after termination";
      const after = await runner.run("def solve():\n    return 42", [{ args: [], expected: 42 }]);
      record("fresh runner works after termination", after.type === "done" && after.checks[0]?.passed);
      status.textContent = "Checking explicit Stop";
      stopWhenReady = true;
      const stoppedRun = await runner.run("while True:\n    pass");
      stopWhenReady = false;
      record(
        "Stop terminates running Python",
        stoppedRun.stopped === true &&
          performance.now() - readyAt < 1500 &&
          !document.querySelector("iframe"),
      );
      const count = await fetch("/probe-count").then((r) => r.json());
      record("zero private network requests", count.networkProbeRequests === 0, JSON.stringify(count));
    }
  } catch (e) {
    record("harness execution", false, String(e));
  }
  status.textContent = `${stopped ? "Stopped" : "Complete"}: ${results.filter((r) => r.passed).length}/${results.length} passed`;
  document.querySelector("#details").textContent = JSON.stringify(
    { at: new Date().toISOString(), browser: navigator.userAgent, results },
    null,
    2,
  );
  document.querySelector("#run").disabled = false;
};
