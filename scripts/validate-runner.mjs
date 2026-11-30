import { chromium, firefox } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
const useFirefox = process.argv.includes("--firefox"),
  kind = useFirefox ? "firefox" : "chromium";
const browser = await (useFirefox ? firefox : chromium).launch({
  headless: true,
  ...(!useFirefox
    ? process.argv.includes("--chrome")
      ? { channel: "chrome" }
      : { executablePath: chromium.executablePath() }
    : {}),
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.log("PAGE ERROR: " + e.message);
});
page.on("console", (m) => {
  if (m.type() === "error") {
    errors.push(m.text());
    console.log("CONSOLE: " + m.text().slice(0, 300));
  }
});
try {
  await page.goto("http://127.0.0.1:8799/");
  await page.getByRole("button", { name: "Run curriculum and isolation checks" }).click();
  let last = "";
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(2000);
    const status = await page.locator("#status").textContent();
    if (status !== last) {
      console.log(status);
      last = status;
    }
    if (/Complete:|Stopped:/.test(status)) break;
    if (i === 5)
      for (const frame of page.frames())
        console.log(
          "FRAME",
          frame.url(),
          await frame
            .evaluate(() => ({ stage: document.body?.dataset.stage, scripts: document.scripts.length }))
            .catch((e) => ({ error: e.message })),
        );
  }
  const details = await page.locator("#details").textContent();
  let report;
  try {
    report = JSON.parse(details);
  } catch {
    report = { incomplete: true, details };
  }
  await mkdir("test-results", { recursive: true });
  await writeFile(`test-results/runner-${kind}.json`, JSON.stringify({ ...report, errors }, null, 2));
  if (report.incomplete || report.results?.some((r) => !r.passed)) process.exitCode = 1;
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
