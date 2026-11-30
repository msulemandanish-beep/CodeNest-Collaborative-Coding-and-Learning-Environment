// Reviewed pilot curriculum. Expected values, reference programs and deliberate
// mistakes are versioned together. Client-side checks are practice assessments.
export const CURRICULUM_VERSION = 1;
const task = (brief, starter, tests, solution) => ({ brief, starter, tests, solution });
export const missions = [
  {
    id: "1",
    title: "A greeting with a gap",
    concept: "Strings",
    minutes: 10,
    brief:
      "An AI wrote a greeting, but the words run together. Make solve(name) return Hello, followed by one space and the name.",
    notes:
      "Strings are pieces of text. The + operator joins them exactly as written; it does not insert spaces. return sends a value back to the caller.",
    starter: 'def solve(name):\n    return "Hello," + name\n\nprint(solve("Ada"))\n',
    tests: [
      { args: ["Ada"], expected: "Hello, Ada" },
      { args: ["Sam Lee"], expected: "Hello, Sam Lee" },
    ],
    solution: 'def solve(name):\n    return "Hello, " + name',
    hints: [
      "Compare the expected greeting with the output character by character.",
      "The space belongs inside one of the quoted strings.",
      'Put a space after the comma in "Hello, ".',
    ],
    prediction: {
      question: 'What does "Hi" + "Bo" produce?',
      choices: ["Hi Bo", "HiBo", "An error"],
      answer: 1,
      why: "Joining strings adds no extra characters.",
    },
    check: task(
      "Return Welcome, followed by a space, the name, and an exclamation mark.",
      'def solve(name):\n    return "Welcome," + name\n',
      [
        { args: ["Mina"], expected: "Welcome, Mina!" },
        { args: ["Jo"], expected: "Welcome, Jo!" },
      ],
      'def solve(name):\n    return "Welcome, " + name + "!"',
    ),
  },
  {
    id: "2",
    title: "Text is not a total",
    concept: "Numbers and types",
    minutes: 10,
    brief:
      "Prices arrive as whole-number strings. Fix solve(price, quantity) to return their numeric product.",
    notes:
      '"4" is text and 4 is a number. int("4") converts valid whole-number text to an integer. Multiplying text by an integer repeats the text.',
    starter: 'def solve(price, quantity):\n    return price * quantity\n\nprint(solve("4", 3))\n',
    tests: [
      { args: ["4", 3], expected: 12 },
      { args: ["12", 2], expected: 24 },
      { args: ["5", 0], expected: 0 },
    ],
    solution: "def solve(price, quantity):\n    return int(price) * quantity",
    hints: [
      "Check the type of price.",
      "Turn the price text into an integer before multiplying.",
      "Use int(price) * quantity.",
    ],
    prediction: {
      question: 'What does "3" * 2 produce?',
      choices: ["6", '"33"', "5"],
      answer: 1,
      why: "Text multiplied by an integer is repeated.",
    },
    check: task(
      "Both inputs are whole-number strings. Return their numeric sum.",
      "def solve(a, b):\n    return a + b\n",
      [
        { args: ["3", "7"], expected: 10 },
        { args: ["12", "0"], expected: 12 },
      ],
      "def solve(a, b):\n    return int(a) + int(b)",
    ),
  },
  {
    id: "3",
    title: "The boundary bug",
    concept: "Conditions",
    minutes: 10,
    brief:
      'A learner passes with 50 points or more. Fix solve(score) to return "pass" or "retry", including exactly 50.',
    notes:
      "A condition chooses which branch runs. > excludes equality; >= includes it. Boundary values often reveal bugs that ordinary values miss.",
    starter:
      'def solve(score):\n    if score > 50:\n        return "pass"\n    return "retry"\n\nprint(solve(50))\n',
    tests: [
      { args: [50], expected: "pass" },
      { args: [49], expected: "retry" },
      { args: [100], expected: "pass" },
      { args: [0], expected: "retry" },
    ],
    solution: 'def solve(score):\n    if score >= 50:\n        return "pass"\n    return "retry"',
    hints: [
      "Try the exact cutoff, not just 49 and 51.",
      "The comparison must include equality.",
      "Use score >= 50.",
    ],
    prediction: {
      question: "Is 10 > 10 true?",
      choices: ["Yes", "No"],
      answer: 1,
      why: "> means strictly greater than; equal values do not satisfy it.",
    },
    check: task(
      'Return "free" when a basket total is 25 or more; otherwise return "paid".',
      'def solve(total):\n    if total > 25:\n        return "free"\n    return "paid"',
      [
        { args: [25], expected: "free" },
        { args: [24], expected: "paid" },
        { args: [26], expected: "free" },
      ],
      'def solve(total):\n    return "free" if total >= 25 else "paid"',
    ),
  },
  {
    id: "4",
    title: "Find the final item",
    concept: "List indexing",
    minutes: 10,
    brief: "Return the last item of a list. For an empty list, return None instead of raising an error.",
    notes:
      "List indexes start at zero. The last positive index is len(items) - 1. Index -1 also selects the last item. An empty list has no valid item index.",
    starter: 'def solve(items):\n    return items[len(items)]\n\nprint(solve(["red", "blue"]))\n',
    tests: [
      { args: [["red", "blue"]], expected: "blue" },
      { args: [[7]], expected: 7 },
      { args: [[]], expected: null },
    ],
    solution: "def solve(items):\n    if not items:\n        return None\n    return items[-1]",
    hints: [
      "A list with two items has indexes 0 and 1.",
      "Handle an empty list before indexing.",
      "After the empty check, use items[-1].",
    ],
    prediction: {
      question: 'What is ["a", "b", "c"][1]?',
      choices: ["a", "b", "c"],
      answer: 1,
      why: "Index 0 is a, so index 1 is b.",
    },
    check: task(
      "Return the first item of the list, or None if it is empty.",
      "def solve(items):\n    return items[1]",
      [
        { args: [["cat", "dog"]], expected: "cat" },
        { args: [[9]], expected: 9 },
        { args: [[]], expected: null },
      ],
      "def solve(items):\n    if not items:\n        return None\n    return items[0]",
    ),
  },
  {
    id: "5",
    title: "The missing last step",
    concept: "Loops and range",
    minutes: 12,
    brief: "For a non-negative integer n, return a list of every integer from 1 through n, including n.",
    notes:
      "range(start, stop) includes start and excludes stop. A for loop visits each value once. To include an endpoint, use the next integer as stop.",
    starter:
      "def solve(n):\n    numbers = []\n    for number in range(1, n):\n        numbers.append(number)\n    return numbers\n\nprint(solve(3))\n",
    tests: [
      { args: [3], expected: [1, 2, 3] },
      { args: [1], expected: [1] },
      { args: [0], expected: [] },
    ],
    solution: "def solve(n):\n    return list(range(1, n + 1))",
    hints: [
      "Look at which endpoint range leaves out.",
      "The stop value should be one beyond n.",
      "Use range(1, n + 1).",
    ],
    prediction: {
      question: "Which values are in range(1, 3)?",
      choices: ["1, 2", "1, 2, 3", "0, 1, 2"],
      answer: 0,
      why: "The stop value 3 is excluded.",
    },
    check: task(
      "For a non-negative n, return the integers from 0 through n, including n.",
      "def solve(n):\n    return list(range(n))",
      [
        { args: [2], expected: [0, 1, 2] },
        { args: [0], expected: [0] },
      ],
      "def solve(n):\n    return list(range(n + 1))",
    ),
  },
  {
    id: "6",
    title: "A total that keeps resetting",
    concept: "Accumulators",
    minutes: 12,
    brief:
      "Return the sum of all numbers. The empty list should total zero. Fix the placement of the running total.",
    notes:
      "An accumulator keeps a result across loop iterations. Initialize it before the loop, update it inside the loop, then return it after the loop.",
    starter:
      "def solve(numbers):\n    for number in numbers:\n        total = 0\n        total += number\n    return total\n\nprint(solve([2, 3, 4]))\n",
    tests: [
      { args: [[2, 3, 4]], expected: 9 },
      { args: [[]], expected: 0 },
      { args: [[-2, 5]], expected: 3 },
    ],
    solution:
      "def solve(numbers):\n    total = 0\n    for number in numbers:\n        total += number\n    return total",
    hints: [
      "Trace total through two iterations.",
      "Resetting total inside the loop discards the previous sum.",
      "Move total = 0 above the for line.",
    ],
    prediction: {
      question: "Starting at 0, adding 2 then 3 gives what total?",
      choices: ["3", "5", "0"],
      answer: 1,
      why: "The accumulator retains both additions.",
    },
    check: task(
      "Return the product of all numbers. The product of an empty list is 1.",
      "def solve(numbers):\n    total = 0\n    for number in numbers:\n        total *= number\n    return total",
      [
        { args: [[2, 3, 4]], expected: 24 },
        { args: [[]], expected: 1 },
        { args: [[3, 0, 2]], expected: 0 },
      ],
      "def solve(numbers):\n    total = 1\n    for number in numbers:\n        total *= number\n    return total",
    ),
  },
  {
    id: "7",
    title: "Printing is not returning",
    concept: "Function results",
    minutes: 10,
    brief:
      "Another part of the program needs the doubled value. Fix solve(number) to return it, not just display it.",
    notes:
      "print displays a value in the console. return supplies a value to the caller and ends the function. Without a return statement, a function returns None.",
    starter: "def solve(number):\n    print(number * 2)\n\nprint(solve(6))\n",
    tests: [
      { args: [6], expected: 12 },
      { args: [0], expected: 0 },
      { args: [-3], expected: -6 },
    ],
    solution: "def solve(number):\n    return number * 2",
    hints: [
      "Look at both lines printed by the example.",
      "A caller needs a value it can use in another expression.",
      "Replace print(number * 2) with return number * 2.",
    ],
    prediction: {
      question: "A function reaches its end without return. What value does its caller receive?",
      choices: ["0", "None", "The last printed text"],
      answer: 1,
      why: "Python returns None when no explicit value is returned.",
    },
    check: task(
      "Return the square of number so callers can use it.",
      "def solve(number):\n    print(number * number)",
      [
        { args: [4], expected: 16 },
        { args: [-3], expected: 9 },
        { args: [0], expected: 0 },
      ],
      "def solve(number):\n    return number * number",
    ),
  },
  {
    id: "8",
    title: "The missing dictionary key",
    concept: "Dictionaries",
    minutes: 12,
    brief:
      "Look up a learner name in the scores dictionary. Return its score, or 0 when the name is missing.",
    notes:
      "A dictionary maps keys to values. scores[name] raises KeyError for a missing name. scores.get(name, default) returns a default only when the key is absent.",
    starter: 'def solve(scores, name):\n    return scores[name]\n\nprint(solve({"Ada": 8}, "Bo"))\n',
    tests: [
      { args: [{ Ada: 8 }, "Ada"], expected: 8 },
      { args: [{ Ada: 8 }, "Bo"], expected: 0 },
      { args: [{}, "Jo"], expected: 0 },
    ],
    solution: "def solve(scores, name):\n    return scores.get(name, 0)",
    hints: [
      "The absent name is still a valid input for this mission.",
      "Dictionary get accepts a fallback value.",
      "Use scores.get(name, 0).",
    ],
    prediction: {
      question: 'What does {"x": 2}.get("y", 9) return?',
      choices: ["2", "9", "An error"],
      answer: 1,
      why: "y is missing, so get returns its default, 9.",
    },
    check: task(
      'Return the color for a name, or "unknown" when no color is recorded.',
      "def solve(colors, name):\n    return colors[name]",
      [
        { args: [{ Ada: "blue" }, "Ada"], expected: "blue" },
        { args: [{}, "Bo"], expected: "unknown" },
      ],
      'def solve(colors, name):\n    return colors.get(name, "unknown")',
    ),
  },
  {
    id: "9",
    title: "Do not remove as you walk",
    concept: "Filtering lists",
    minutes: 15,
    brief:
      "Return only the non-negative numbers, preserving their order. Keep zero and leave the original input unchanged.",
    notes:
      "Removing an item while iterating over the same list shifts later items and can skip them. Build a new list with the values you want to keep.",
    starter:
      "def solve(numbers):\n    for number in numbers:\n        if number < 0:\n            numbers.remove(number)\n    return numbers\n\nprint(solve([-2, -1, 3]))\n",
    tests: [
      { args: [[-2, -1, 3]], expected: [3], unchanged: true },
      { args: [[0, 2, -4]], expected: [0, 2], unchanged: true },
      { args: [[]], expected: [], unchanged: true },
    ],
    solution:
      "def solve(numbers):\n    result = []\n    for number in numbers:\n        if number >= 0:\n            result.append(number)\n    return result",
    hints: [
      "Try two negative values next to each other.",
      "Create an empty result list and append values to keep.",
      "Keep a number when number >= 0; do not remove from numbers.",
    ],
    prediction: {
      question: "Which comparison keeps zero and positive numbers?",
      choices: ["number > 0", "number >= 0", "number < 0"],
      answer: 1,
      why: ">= includes zero.",
    },
    check: task(
      "Return only strictly positive numbers in order, leaving the input unchanged.",
      "def solve(numbers):\n    return numbers",
      [
        { args: [[-1, 0, 2, 3]], expected: [2, 3], unchanged: true },
        { args: [[]], expected: [], unchanged: true },
      ],
      "def solve(numbers):\n    return [n for n in numbers if n > 0]",
    ),
  },
  {
    id: "10",
    title: "Review the AI receipt",
    concept: "Debugging a whole function",
    minutes: 15,
    brief:
      "Each item has a whole-number price string and a quantity. Return the numeric basket total. Apply a discount of 10 when the total is at least 50.",
    notes:
      "Debug a small program in layers: check input types, accumulate values, test the exact boundary, and verify the returned value. Re-run earlier passing cases after each fix.",
    starter:
      'def solve(items):\n    total = 0\n    for item in items:\n        total = int(item["price"]) * item["quantity"]\n    if total > 50:\n        total -= 10\n    return total\n\nprint(solve([{"price": "10", "quantity": 2}, {"price": "15", "quantity": 2}]))\n',
    tests: [
      {
        args: [
          [
            { price: "10", quantity: 2 },
            { price: "15", quantity: 2 },
          ],
        ],
        expected: 40,
      },
      { args: [[{ price: "7", quantity: 3 }]], expected: 21 },
      { args: [[]], expected: 0 },
      { args: [[{ price: "30", quantity: 2 }]], expected: 50 },
    ],
    solution:
      'def solve(items):\n    total = 0\n    for item in items:\n        total += int(item["price"]) * item["quantity"]\n    if total >= 50:\n        total -= 10\n    return total',
    hints: [
      "There are two bugs: one inside the loop and one at the boundary.",
      "Add each line total to the accumulator rather than replacing it.",
      "Use += for accumulation and >= 50 for the discount threshold.",
    ],
    prediction: {
      question: "A basket totals exactly 50 before this mission’s discount. What should it cost?",
      choices: ["50", "40", "10"],
      answer: 1,
      why: "The threshold includes 50, so subtract 10.",
    },
    check: task(
      "Total every item’s whole-number price string times quantity. Add a delivery fee of 5 only when the total is below 30, including an empty basket.",
      'def solve(items):\n    total = 0\n    for item in items:\n        total = int(item["price"]) * item["quantity"]\n    if total <= 30:\n        total += 5\n    return total',
      [
        { args: [[{ price: "10", quantity: 3 }]], expected: 30 },
        {
          args: [
            [
              { price: "4", quantity: 2 },
              { price: "5", quantity: 2 },
            ],
          ],
          expected: 23,
        },
        { args: [[]], expected: 5 },
      ],
      'def solve(items):\n    total = 0\n    for item in items:\n        total += int(item["price"]) * item["quantity"]\n    if total < 30:\n        total += 5\n    return total',
    ),
  },
];
export const getMission = (id) => missions.find((m) => m.id === String(id));
