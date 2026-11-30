import { test, expect } from "@playwright/test";
import { base, accounts, openAccount, post, plain, skip } from "../private-helpers.mjs";
import { random, unbase64 } from "../../shared/crypto.mjs";
import { missions } from "../../shared/missions.mjs";
import { writeFile } from "node:fs/promises";
async function totp(secret) {
  const step = Math.floor(Date.now() / 30000),
    counter = new Uint8Array(8);
  new DataView(counter.buffer).setBigUint64(0, BigInt(step));
  const key = await crypto.subtle.importKey("raw", unbase64(secret), { name: "HMAC", hash: "SHA-1" }, false, [
      "sign",
    ]),
    mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter)),
    o = mac[19] & 15;
  return String(
    (((mac[o] & 127) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3]) % 1000000,
  ).padStart(6, "0");
}

test("account privacy, CSRF, two-step recovery and session revocation", async ({ browser }) => {
  const context = await browser.newContext(),
    other = await browser.newContext(),
    account = accounts[3];
  try {
    expect((await context.request.get(base + "/api/v2/me")).status()).toBe(401);
    const page = await openAccount(context, account);
    expect(
      (
        await context.request.post(base + "/api/v2/account/profile", {
          headers: { Origin: "https://attacker.invalid" },
          data: { name: "Forged" },
        })
      ).status(),
    ).toBe(403);
    const before = await context.request.get(base + "/api/v2/me").then((r) => r.json());
    expect(before.user.name).toBe(account.name);
    const oldCookie = (await context.cookies()).find((c) => c.name === "cn_account");
    expect(oldCookie.httpOnly).toBe(true);
    expect(oldCookie.sameSite).toBe("Lax");
    expect(await page.evaluate(() => document.cookie)).not.toContain(oldCookie.value);
    const secret = random(20),
      enabled = await post(context, "/account/mfa", { secret, code: await totp(secret) });
    expect(enabled.status()).toBe(200);
    const { recoveryCodes } = await enabled.json();
    expect(recoveryCodes).toHaveLength(8);
    await writeFile(
      "test-results/mfa-recovery.local.json",
      JSON.stringify({ accountId: account.id, recoveryCodes }),
      { mode: 0o600 },
    );
    await other.addCookies([oldCookie]);
    expect((await other.request.get(base + "/api/v2/me")).status()).toBe(401);
    const login = { email: account.email, password: account.password };
    expect((await post(other, "/auth/password/login", login)).status()).toBe(401);
    expect((await post(other, "/auth/password/login", { ...login, code: recoveryCodes[0] })).status()).toBe(
      200,
    );
    expect((await post(other, "/auth/password/login", { ...login, code: recoveryCodes[0] })).status()).toBe(
      401,
    );
    expect((await post(other, "/account/mfa/disable", { code: recoveryCodes[1] })).status()).toBe(200);
    expect((await context.request.get(base + "/api/v2/me")).status()).toBe(401);
    const me = await other.request.get(base + "/api/v2/me").then((r) => r.json());
    expect(me.user.hasMfa).toBe(false);
    expect(me.user.email).toBe(account.email);
    expect((await post(other, "/auth/logout-all", {})).status()).toBe(200);
    expect((await other.request.get(base + "/api/v2/me")).status()).toBe(401);
  } finally {
    await context.close();
    await other.close();
  }
});

test("reviewed curriculum and progress work without workspace encryption", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } }),
    other = await browser.newContext();
  await context.addInitScript(() =>
    Object.defineProperty(navigator, "gpu", { value: undefined, configurable: true }),
  );
  try {
    const page = await openAccount(context, accounts[1]);
    let modelRequests = 0;
    page.on("request", (r) => {
      if (/huggingface|hf\.co|raw\.githubusercontent/.test(r.url())) modelRequests++;
    });
    await page.goto(base + "/progress");
    await expect(page.locator(".cn-curriculum article")).toHaveCount(10);
    await page
      .locator(".cn-curriculum article")
      .first()
      .getByRole("button", { name: "Practise", exact: true })
      .click();
    await skip(page);
    await page.getByText("Reviewed hints · no AI needed", { exact: true }).click();
    await page.getByRole("button", { name: "Show a reviewed hint" }).click();
    await expect(page.locator(".cn-reviewed")).toContainText(missions[0].hints[0]);
    await (await plain(page)).fill(missions[0].solution);
    await page.getByRole("button", { name: "Test the fix" }).click();
    await expect(
      page.getByText("Your shared fix passes. Each learner can try the individual check."),
    ).toBeVisible({ timeout: 120000 });
    const sharedCode = await (await plain(page)).inputValue();
    await page.getByRole("button", { name: "Individual check", exact: true }).click();
    const individual = page.getByLabel("Individual Python code");
    await individual.fill(missions[0].check.solution + "\n# PROGRESS_SENTINEL");
    await page.getByRole("button", { name: "Check my understanding" }).click();
    await expect(page.getByText("You solved it. Your individual progress is saved.")).toBeVisible({
      timeout: 120000,
    });
    await page.getByRole("button", { name: "Close dialog" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await (await plain(page)).inputValue()).toBe(sharedCode);
    const stored = await context.request.get(base + "/api/v2/me").then((r) => r.json()),
      record = stored.progress.find((r) => r.item_id === "mission-1");
    expect(record.data.checkPassed).toBe(true);
    expect(record.data.teamPassed).toBe(true);
    expect(JSON.stringify(record)).toContain("PROGRESS_SENTINEL");
    await openAccount(other, accounts[2]);
    const outsider = await other.request
      .get(base + "/api/v2/me?accountId=" + accounts[1].id)
      .then((r) => r.json());
    expect(outsider.user.id).toBe(accounts[2].id);
    expect(JSON.stringify(outsider.progress)).not.toContain("PROGRESS_SENTINEL");
    await page.reload();
    await page.getByRole("button", { name: "Individual check", exact: true }).click();
    await expect(page.getByLabel("Individual Python code")).toHaveValue(/PROGRESS_SENTINEL/);
    await page.getByRole("button", { name: "Close dialog" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.screenshot({ path: "test-results/private-mobile.png", fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(modelRequests).toBe(0);
  } finally {
    await context.close();
    await other.close();
  }
});
