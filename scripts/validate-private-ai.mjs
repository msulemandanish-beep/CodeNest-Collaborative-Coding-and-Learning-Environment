// A dedicated synthetic browser profile keeps the consented model download
// between runs. Never point this at a personal Chrome profile.
import { chromium, expect } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
const base = "http://localhost:8787";
const [account] = JSON.parse(await readFile("test-results/private-fixtures.local.json", "utf8"));
const manifest = JSON.parse(await readFile("client/src/ai/model-manifest.json", "utf8"));
await mkdir("test-results", { recursive: true });
const context = await chromium.launchPersistentContext(resolve("test-results/private-ai-profile"), {
    channel: "chrome",
    headless: true,
    viewport: { width: 1440, height: 950 },
  }),
  page = await context.newPage();
const report = { at: new Date().toISOString(), base, model: "Qwen2.5-Coder-0.5B", requests: 0, errors: [] };
page.on("request", (r) => {
  if (/huggingface|hf\.co|raw\.githubusercontent/.test(r.url())) report.requests++;
});
page.on("pageerror", (e) => report.errors.push(e.message));
page.on("console", (m) => {
  if (m.type() === "error") report.errors.push(m.text().slice(0, 800));
});
page.on("requestfailed", (r) => {
  if (/huggingface|hf\.co|raw\.githubusercontent/.test(r.url()))
    report.errors.push({ file: new URL(r.url()).pathname.split("/").pop(), failure: r.failure()?.errorText });
});
const persist = async () => writeFile("test-results/private-ai.json", JSON.stringify(report, null, 2));
async function authenticate() {
  await page.goto(base + "/rooms");
  const email = page.getByLabel("Email address", { exact: true });
  if (await email.isVisible({ timeout: 45000 }).catch(() => false)) {
    await email.fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: /Welcome,/ })).toBeVisible();
}
try {
  await authenticate();
  let roomId = await readFile("test-results/private-ai-room.local", "utf8").catch(() => "");
  if (roomId) {
    const me = await page.evaluate(() => fetch("/api/v2/me").then((response) => response.json()));
    if (!me.rooms?.some((room) => room.room_id === roomId)) roomId = "";
  }
  if (!roomId) {
    await page.getByLabel("Room name", { exact: true }).fill("Local AI validation");
    await page.getByRole("button", { name: "Create room", exact: true }).click();
    await expect(page.getByRole("heading", { name: "A tutor that stays with you." })).toBeVisible();
    roomId = new URL(page.url()).pathname.split("/")[2];
    await writeFile("test-results/private-ai-room.local", roomId);
  } else await page.goto(base + "/room/" + roomId + "/setup?next=learn");
  await expect(page.getByRole("heading", { name: "A tutor that stays with you." })).toBeVisible();
  report.noRequestsBeforeConsent = report.requests === 0;
  report.disclosure = await page.locator(".cn-setup-card").innerText();
  // A normal rerun auto-loads the saved tutor and never silently downloads 881 MB.
  const consent = page.getByRole("checkbox", { name: /ready to download/ }),
    ready = page.getByRole("button", { name: /^Continue (to Learning Mode|to my room)$/ }),
    action = page.getByRole("button", {
      name: /^(Download local AI|Resume local AI download|Load saved tutor)$/,
    });
  if (!(await ready.isVisible())) {
    await expect(ready.or(action)).toBeVisible({ timeout: 240000 });
    if (await action.isVisible()) {
      const label = await action.innerText();
      if (/^Download|^Resume/.test(label) && !process.argv.includes("--download"))
        throw Error(
          "The dedicated AI profile is missing model files. Rerun once with --download; completed files will resume.",
        );
      if (await consent.isVisible()) await consent.check();
      await action.click();
    }
  }
  let lastBucket = -1;
  for (let i = 0; i < 900; i++) {
    await page.waitForTimeout(2000);
    const progress = await page
        .locator("progress")
        .getAttribute("value")
        .catch(() => null),
      bucket = Math.floor((Number(progress || 0) / manifest.total) * 20);
    if (bucket !== lastBucket) {
      lastBucket = bucket;
      report.downloadBytes = Number(progress || 0);
      console.log(`Tutor download: ${Math.floor((Number(progress || 0) / manifest.total) * 100)}%`);
      await persist();
    }
    if (await page.getByRole("button", { name: /^Continue (to Learning Mode|to my room)$/ }).isVisible()) {
      report.loaded = true;
      break;
    }
    if (await page.getByRole("alert").isVisible()) throw Error(await page.getByRole("alert").innerText());
  }
  if (!report.loaded)
    throw Error("Model did not load within the bounded validation window. Completed files remain cached.");
  report.downloadBytes = manifest.total;
  await persist();
  console.log("Cached local tutor loaded. Testing real generation.");
  await page.getByRole("button", { name: /^Continue (to Learning Mode|to my room)$/ }).click();
  const start = page.getByRole("button", { name: "Start Learning Mode" }),
    generate = page.getByRole("button", { name: "Generate task", exact: true });
  await expect(start.or(generate)).toBeVisible({ timeout: 30000 });
  if (await start.isVisible()) await start.click();
  await expect(generate).toBeVisible({ timeout: 30000 });
  await generate.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What would you like to learn?").fill("Sum a list of integers using a loop");
  await dialog.getByLabel("Time for your team").selectOption("5");
  const generateButton = dialog.getByRole("button", { name: "Generate task", exact: true });
  report.generateControl = await generateButton.evaluate((button) => ({
    type: button.type,
    form: !!button.form,
    valid: button.form?.checkValidity(),
  }));
  await generateButton.click();
  await page.waitForTimeout(300);
  report.generationStarted = await dialog
    .getByRole("button", { name: "Preparing your challenge…" })
    .isVisible();
  console.log("Generation started:", report.generationStarted, report.generateControl);
  await persist();
  if (!report.generationStarted) throw Error("Generate task did not enter its preparation state.");
  await expect(
    dialog.getByRole("button", { name: "Prepare challenge in the room" }).or(dialog.getByRole("alert")),
  ).toBeVisible({ timeout: 300000 });
  if (await dialog.getByRole("alert").isVisible()) throw Error(await dialog.getByRole("alert").innerText());
  report.taskValidated = true;
  report.taskPreview = await dialog.locator(".cn-task-preview").innerText();
  await dialog.getByRole("button", { name: "Prepare challenge in the room" }).click();
  await page.getByRole("button", { name: "Start 5-minute challenge" }).click();
  await page.getByRole("button", { name: "Submit team work" }).click();
  await page.getByRole("button", { name: "Evaluate frozen submission" }).click();
  await expect(page.getByRole("heading", { name: "A look at your team’s work" })).toBeVisible({
    timeout: 180000,
  });
  report.evaluated = true;
  report.evaluation = await page.getByRole("dialog").innerText();
  await page.screenshot({ path: "test-results/private-ai-report.png" });
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Finish & return to practice" }).click();
  await expect(page.getByRole("button", { name: "Start Learning Mode" })).toBeVisible();
  await expect(page.locator(".monaco-editor")).toBeVisible();
  await page.locator(".monaco-editor").click();
  await page.keyboard.press("Control+End");
  await page.keyboard.insertText("\n# Editor unlocked after Learning Mode");
  await page.getByRole("button", { name: "Plain editor", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Shared Python code" })).toHaveValue(
    /Editor unlocked after Learning Mode/,
  );
  report.editorUnlockedAfterLearning = true;
  await expect(page.getByRole("button", { name: "Start Learning Mode" })).toBeVisible();
  const before = report.requests;
  await page.reload();
  await expect(page.getByText("On your device", { exact: true })).toBeVisible({ timeout: 240000 });
  report.autoRestoredAfterReload = true;
  report.cacheReuseNoDownload = report.requests === before;
  report.passed =
    report.noRequestsBeforeConsent &&
    report.loaded &&
    report.taskValidated &&
    report.evaluated &&
    report.editorUnlockedAfterLearning &&
    report.autoRestoredAfterReload &&
    report.cacheReuseNoDownload;
  console.log(JSON.stringify({ ...report, disclosure: undefined }, null, 2));
} catch (e) {
  report.validation = await page
    .locator(".cn-validation pre")
    .textContent()
    .catch(() => null);
  report.error = e.message;
  report.passed = false;
  console.error(e.message);
  await page.screenshot({ path: "test-results/private-ai-failure.png" }).catch(() => {});
  process.exitCode = 1;
} finally {
  await persist();
  await context.close();
}
