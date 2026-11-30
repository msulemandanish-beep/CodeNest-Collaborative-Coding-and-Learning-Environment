import { localCompletion } from "./ai.js";
export const TASK_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    brief: { type: "string" },
    starter_lines: { type: "array", items: { type: "string" } },
    reference_lines: { type: "array", items: { type: "string" } },
    tests: {
      type: "array",
      items: {
        type: "object",
        properties: { args_json: { type: "string" }, expected_json: { type: "string" } },
        required: ["args_json", "expected_json"],
        additionalProperties: false,
      },
    },
  },
  required: ["title", "brief", "starter_lines", "reference_lines", "tests"],
  additionalProperties: false,
};
export function validateTask(task) {
  if (
    !task ||
    typeof task.title !== "string" ||
    task.title.length < 3 ||
    task.title.length > 100 ||
    typeof task.brief !== "string" ||
    task.brief.length < 20 ||
    task.brief.length > 3000 ||
    typeof task.starter !== "string" ||
    task.starter.length > 5000 ||
    typeof task.reference !== "string" ||
    task.reference.length > 6000 ||
    !Array.isArray(task.tests) ||
    task.tests.length < 3 ||
    task.tests.length > 8
  )
    throw Error("The generated task was incomplete. Please generate another.");
  if (!/def\s+solve\s*\(/.test(task.starter) || !/def\s+solve\s*\(/.test(task.reference))
    throw Error("The task needs a solve function. Please generate another.");
  if (
    task.tests.some(
      (t) =>
        !Array.isArray(t.args) ||
        t.args.length > 4 ||
        !Object.hasOwn(t, "expected") ||
        JSON.stringify(t).length > 1500,
    )
  )
    throw Error("The task’s checks are invalid. Please generate another.");
  if (new Set(task.tests.map((t) => JSON.stringify(t.args))).size !== task.tests.length)
    throw Error("The task repeated its examples. Please generate another.");
  return task;
}
const DIFFICULTY_GUIDE = {
  Beginner:
    "Beginner: 1 simple concept, 1-2 parameters, basic logic, 3-6 line solution, straightforward cases.",
  Intermediate:
    "Intermediate: combine 2 concepts (e.g. filtering + counting, dicts, strings), handle edge cases (empty/ties/bounds), 6-12 line solution.",
  Advanced:
    "Advanced: multi-step algorithmic logic, state tracking, grouping/sorting or recursion with tricky edge cases, 8-18 line solution.",
};
const THEMES = [
  "scores and leaderboards",
  "weather temperatures",
  "shop discounts",
  "usernames and messages",
  "music playlists",
  "delivery timers",
  "classroom grades",
  "sensor readings",
  "ticket queues",
  "inventory counts",
];
const FALLBACK_BANK = [
  {
    tags: /loop|count|sum|number|math/i,
    level: "Beginner",
    title: "Count passing scores",
    brief:
      "Write solve(scores, cutoff) to loop through scores and return how many are at least cutoff. For example, solve([40, 55, 70], 50) returns 2.",
    starter: "def solve(scores, cutoff):\n    pass",
    reference:
      "def solve(scores, cutoff):\n    total = 0\n    for score in scores:\n        if score >= cutoff:\n            total += 1\n    return total",
    tests: [
      { args: [[40, 55, 70], 50], expected: 2 },
      { args: [[10, 20], 50], expected: 0 },
      { args: [[], 50], expected: 0 },
    ],
  },
  {
    tags: /string|text|word|char|format/i,
    level: "Beginner",
    title: "Count vowels in text",
    brief:
      'Write solve(text) to return the number of vowels (a, e, i, o, u, case-insensitive) in text. For example, solve("Hello") returns 2.',
    starter: "def solve(text):\n    pass",
    reference:
      'def solve(text):\n    count = 0\n    for ch in text.lower():\n        if ch in "aeiou":\n            count += 1\n    return count',
    tests: [
      { args: ["Hello"], expected: 2 },
      { args: ["SKY"], expected: 0 },
      { args: ["CodeNest"], expected: 3 },
    ],
  },
  {
    tags: /list|array|filter|sort/i,
    level: "Intermediate",
    title: "Unique items in order",
    brief:
      "Write solve(items) to return a new list keeping only the first occurrence of each item in order. For example, solve([3, 1, 3, 2, 1]) returns [3, 1, 2].",
    starter: "def solve(items):\n    pass",
    reference:
      "def solve(items):\n    seen = set()\n    result = []\n    for item in items:\n        if item not in seen:\n            seen.add(item)\n            result.append(item)\n    return result",
    tests: [
      { args: [[3, 1, 3, 2, 1]], expected: [3, 1, 2] },
      { args: [[]], expected: [] },
      { args: [["a", "a", "b"]], expected: ["a", "b"] },
    ],
  },
  {
    tags: /dict|map|freq|count|hash/i,
    level: "Intermediate",
    title: "Word frequency map",
    brief:
      'Write solve(words) to return a dictionary mapping each lowercase word to how many times it appears. For example, solve(["Hi", "hi", "go"]) returns {"hi": 2, "go": 1}.',
    starter: "def solve(words):\n    pass",
    reference:
      "def solve(words):\n    counts = {}\n    for word in words:\n        key = word.lower()\n        counts[key] = counts.get(key, 0) + 1\n    return counts",
    tests: [
      { args: [["Hi", "hi", "go"]], expected: { hi: 2, go: 1 } },
      { args: [[]], expected: {} },
      { args: [["py"]], expected: { py: 1 } },
    ],
  },
  {
    tags: /recurs/i,
    level: "Intermediate",
    title: "Recursive digit sum",
    brief:
      "Write solve(n) using recursion to return the sum of digits of non-negative integer n. For example, solve(472) returns 13.",
    starter: "def solve(n):\n    pass",
    reference: "def solve(n):\n    if n < 10:\n        return n\n    return (n % 10) + solve(n // 10)",
    tests: [
      { args: [472], expected: 13 },
      { args: [0], expected: 0 },
      { args: [905], expected: 14 },
    ],
  },
  {
    tags: /./,
    level: "Advanced",
    title: "Longest streak target",
    brief:
      "Write solve(nums, target) to return the longest run of consecutive elements equal to target. For example, solve([1, 2, 2, 1, 2, 2, 2], 2) returns 3.",
    starter: "def solve(nums, target):\n    pass",
    reference:
      "def solve(nums, target):\n    best = 0\n    cur = 0\n    for n in nums:\n        if n == target:\n            cur += 1\n            if cur > best:\n                best = cur\n        else:\n            cur = 0\n    return best",
    tests: [
      { args: [[1, 2, 2, 1, 2, 2, 2], 2], expected: 3 },
      { args: [[5, 5], 1], expected: 0 },
      { args: [[], 2], expected: 0 },
    ],
  },
];
function fallbackTask(topic, difficulty, minutes, avoid = new Set()) {
  const pool = FALLBACK_BANK.filter((t) => !avoid.has(t.title.toLowerCase()));
  const list = pool.length ? pool : FALLBACK_BANK;
  const match =
    list.find((t) => t.tags.test(topic) && t.level === difficulty) ||
    list.find((t) => t.tags.test(topic)) ||
    list.find((t) => t.level === difficulty) ||
    list[0];
  return {
    title: match.title,
    brief: match.brief,
    starter: match.starter,
    reference: match.reference,
    tests: match.tests,
    topic,
    difficulty,
    minutes,
    validated: true,
    generatedAt: Date.now(),
    fallback: true,
  };
}
const parseJsonField = (v) => (typeof v === "string" ? JSON.parse(v) : v);
function parseGeneratedTask(raw, subject, avoid = new Set()) {
  const cleaned = String(raw || "")
    .trim()
    .replace(/^```(?:json)?\s*|\s*```$/g, "");
  const source = JSON.parse(cleaned);
  const refLines = Array.isArray(source.reference_lines)
    ? source.reference_lines
    : typeof source.reference === "string"
      ? source.reference.split("\n")
      : null;
  if (!Array.isArray(refLines) || refLines.length > 60 || refLines.some((line) => typeof line !== "string"))
    throw Error("The task reference code was not valid.");
  const defLine = refLines.find((line) => /^\s*def\s+solve\s*\(/.test(line));
  const starterLines =
    Array.isArray(source.starter_lines) &&
    source.starter_lines.length &&
    source.starter_lines.every((line) => typeof line === "string")
      ? source.starter_lines
      : defLine
        ? [defLine.trim(), "    pass"]
        : null;
  if (!Array.isArray(starterLines) || starterLines.length > 30)
    throw Error("The task starter code was not split into valid lines.");
  source.starter = starterLines.join("\n");
  source.reference = refLines.join("\n");
  delete source.starter_lines;
  delete source.reference_lines;
  if (!Array.isArray(source.tests)) throw Error("The task did not include checks.");
  source.tests = source.tests.map((test) => ({
    args: parseJsonField(Object.hasOwn(test, "args_json") ? test.args_json : test.args),
    expected: parseJsonField(Object.hasOwn(test, "expected_json") ? test.expected_json : test.expected),
  }));
  const task = validateTask(source);
  if (avoid.has(task.title.trim().toLowerCase()))
    throw Error("Repeated a previous task title. Create a completely different problem.");
  if (/\bloops?\b/i.test(subject) && !/\b(for|while)\b/.test(task.reference))
    throw Error("The reference did not use a loop.");
  if (/\brecurs/i.test(subject) && !/def\s+solve[\s\S]*\bsolve\s*\(/.test(task.reference))
    throw Error("The reference did not use recursion.");
  return task;
}
function taskProgressStage(partial, onStatus) {
  if (partial.includes('"tests"')) onStatus("AI tutor is creating test cases…");
  else if (partial.includes('"reference_lines"')) onStatus("AI tutor is writing the reference solution…");
  else if (partial.includes('"starter_lines"')) onStatus("AI tutor is preparing starter code…");
  else if (partial.includes('"brief"')) onStatus("AI tutor is writing the challenge brief…");
}
export async function generateTask(
  { topic, difficulty, minutes, avoidTitles = [] },
  runner,
  onStatus,
  signal,
) {
  const subject = (topic || "Python problem solving").trim().slice(0, 100);
  const avoid = new Set((avoidTitles || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));
  const theme = THEMES[Math.floor(Math.random() * THEMES.length)];
  const diffRule = DIFFICULTY_GUIDE[difficulty] || DIFFICULTY_GUIDE.Beginner;
  const avoidText = avoid.size
    ? `Avoid titles: ${[...avoid].slice(-5).join(", ")}.`
    : 'Be original (never "Double a number").';
  const prompt = `Topic: ${subject} | ${diffRule} | ${minutes} min | Theme: ${theme}. ${avoidText}
Output ONLY compact JSON with exact keys:
{"title":"short title","brief":"1-2 short sentences with 1 example","starter_lines":["def solve(...):","    pass"],"reference_lines":["def solve(...):","    ..."],"tests":[{"args_json":"[...]","expected_json":"..."}]}
Rules: pure solve() with 1-2 params, stdlib only, <=10 reference lines, exactly 3 simple valid tests (include 1 edge case). Ensure expected_json matches solve(*args) exactly.`;
  let feedback = "",
    last;
  for (let attempt = 1; attempt <= 2; attempt++) {
    signal?.throwIfAborted();
    onStatus(attempt === 1 ? "AI tutor is planning your challenge…" : "AI tutor is refining the challenge…");
    const messages = [
      {
        role: "system",
        content:
          "Create compact, valid JSON Python challenges. Keep code short and test answers 100% accurate.",
      },
      { role: "user", content: prompt + (feedback ? `\nFix: ${feedback}` : "") },
    ];
    const raw = await localCompletion(messages, {
      maxTokens: 340,
      temperature: attempt === 1 ? 0.62 : 0.25,
      topP: 0.9,
      repetitionPenalty: 1.04,
      schema: TASK_SCHEMA,
      onToken: (partial) => taskProgressStage(partial, onStatus),
    });
    try {
      signal?.throwIfAborted();
      onStatus("AI tutor is verifying the task structure…");
      const task = parseGeneratedTask(raw, subject, avoid);
      onStatus("AI tutor is testing the solution in Python…");
      const result = await runner.run(task.reference, task.tests);
      signal?.throwIfAborted();
      if (
        result.type === "done" &&
        result.checks?.length === task.tests.length &&
        result.checks.every((c) => c.passed)
      ) {
        onStatus("All checks passed — your challenge is ready!");
        return { ...task, topic: subject, difficulty, minutes, validated: true, generatedAt: Date.now() };
      }
      last = { task, result };
      feedback = `Reference failed checks: ${JSON.stringify(result).slice(0, 400)}`;
    } catch (error) {
      signal?.throwIfAborted();
      last = { message: error.message, raw: String(raw || "").slice(0, 1500) };
      feedback = `${error.message}`;
    }
  }
  onStatus("Loading a verified topic-matched challenge…");
  const task = fallbackTask(subject, difficulty, minutes, avoid),
    result = await runner.run(task.reference, task.tests);
  signal?.throwIfAborted();
  if (
    result.type === "done" &&
    result.checks?.length === task.tests.length &&
    result.checks.every((check) => check.passed)
  )
    return task;
  const error = Error(
    "The local tutor could not produce a verified task after two attempts. Nothing was shared. Try a simpler topic.",
  );
  error.validation = last;
  throw error;
}
const REPORT_SCHEMA = {
  type: "object",
  properties: {
    readability: { type: "number" },
    robustness: { type: "number" },
    summary: { type: "string" },
    comments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          file: { type: "string" },
          line: { type: "integer" },
          comment: { type: "string" },
          improvement: { type: "string" },
        },
        required: ["file", "line", "comment", "improvement"],
        additionalProperties: false,
      },
    },
  },
  required: ["readability", "robustness", "summary", "comments"],
  additionalProperties: false,
};
export async function evaluateTask(task, files, runner, onStatus, signal) {
  signal?.throwIfAborted();
  if (Object.values(files).reduce((n, code) => n + code.length, 0) > 6000)
    throw Error(
      "This local tutor can review up to 6,000 code characters. This frozen submission is larger. Export it, then finish this challenge before preparing a shorter one.",
    );
  onStatus("AI tutor is running your frozen code against task checks…");
  const result = await runner.run(files, task.tests, "main.py");
  signal?.throwIfAborted();
  const checks = result.checks || [],
    passed = checks.filter((c) => c.passed).length;
  onStatus("AI tutor started reading the frozen code…");
  const numbered = Object.entries(files)
    .map(
      ([name, text]) =>
        `FILE ${name}\n` +
        text
          .split("\n")
          .map((l, i) => `${i + 1}: ${l}`)
          .join("\n"),
    )
    .join("\n")
    .slice(0, 2000);
  onStatus("AI tutor started analysing your code…");
  const raw = await localCompletion(
    [
      {
        role: "system",
        content:
          'Output compact JSON reviewing Python code. Exact keys: {"readability":0-2,"robustness":0-2,"summary":"ok","comments":[{"file":"main.py","line":1,"comment":"<=10 words","improvement":"<=10 words"}]}. Max 2 comments.',
      },
      {
        role: "user",
        content: `Checks: ${passed}/${task.tests.length}. Error: ${result.type === "error" ? String(result.text || "").slice(0, 150) : "none"}\n${numbered}`,
      },
    ],
    {
      maxTokens: 150,
      temperature: 0.2,
      topP: 0.9,
      repetitionPenalty: 1.05,
      schema: REPORT_SCHEMA,
      onToken: (partial) => {
        if (partial.includes('"comments"')) onStatus("AI tutor is writing improvement suggestions…");
        else if (partial.includes('"readability"') || partial.includes('"robustness"'))
          onStatus("AI tutor is scoring readability and robustness…");
      },
    },
  );
  signal?.throwIfAborted();
  let report;
  try {
    report = JSON.parse(
      String(raw || "")
        .trim()
        .replace(/^```(?:json)?\s*|\s*```$/g, ""),
    );
  } catch (error) {
    console.warn(
      "CodeNest local AI returned incomplete evaluation JSON; using the verified checks only.",
      error,
    );
    report = { readability: 0, robustness: 0, summary: "", comments: [] };
  }
  const readabilityVal = Number(report?.readability),
    robustnessVal = Number(report?.robustness);
  if (!Number.isFinite(readabilityVal) || !Number.isFinite(robustnessVal))
    throw Error("The tutor produced incomplete feedback. Retry evaluation.");
  const rawComments = Array.isArray(report?.comments) ? report.comments : [];
  const allPassed = result.type === "done" && passed === task.tests.length;
  const correctness = Math.round((passed / task.tests.length) * 60) / 10,
    readability = Math.round(Math.min(2, Math.max(0, readabilityVal)) * 10) / 10,
    robustness = allPassed ? Math.round(Math.min(2, Math.max(0, robustnessVal)) * 10) / 10 : 0;
  // Measured outcomes own the summary; a small model can invent successful tests.
  const summary = allPassed
    ? `All ${task.tests.length} provided checks passed on the frozen submission. Try additional edge cases; these examples do not prove the program is correct for every input.`
    : `The frozen submission passed ${passed} of ${task.tests.length} provided checks. Fix the failing cases before claiming success. Robustness points are withheld until all provided checks pass.`;
  return {
    score: Math.round((correctness + readability + robustness) * 10) / 10,
    correctness,
    readability,
    robustness,
    passed,
    total: task.tests.length,
    checks,
    error: result.type === "error" ? result.text : null,
    summary,
    comments: rawComments
      .filter(
        (c) =>
          c &&
          Object.hasOwn(files, c.file) &&
          Number.isInteger(c.line) &&
          c.line > 0 &&
          c.line <= files[c.file].split("\n").length &&
          typeof c.comment === "string" &&
          typeof c.improvement === "string",
      )
      .slice(0, 8)
      .map((c) => ({ ...c, comment: c.comment.slice(0, 600), improvement: c.improvement.slice(0, 600) })),
    at: Date.now(),
    assessment:
      "Local practice feedback; not a certified assessment. AI style suggestions can be mistaken; the check results above are authoritative.",
  };
}
