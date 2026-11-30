import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const accounts = JSON.parse(await readFile("test-results/private-fixtures.local.json", "utf8"));
async function signIn(page, account) {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: `Welcome, ${account.name}.` })).toBeVisible({
    timeout: 45000,
  });
}
async function skipSetup(page) {
  await expect(page.getByRole("heading", { name: "A tutor that stays with you." })).toBeVisible();
  await page.getByRole("button", { name: "Continue without AI" }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible({ timeout: 20000 });
}
async function plain(page) {
  const toggle = page.getByRole("button", { name: "Plain editor", exact: true });
  if (await toggle.isVisible()) await toggle.click();
  return page.getByRole("textbox", { name: "Shared Python code" });
}
test("accounts can create and collaborate in rooms without a vault gate", async ({ browser }) => {
  test.setTimeout(180000);
  const contexts = await Promise.all(
    accounts.slice(0, 3).map(() => browser.newContext({ viewport: { width: 1440, height: 950 } })),
  );
  const pages = await Promise.all(contexts.map((c) => c.newPage()));
  try {
    await Promise.all(pages.map((page, i) => signIn(page, accounts[i])));
    const host = pages[0];
    await host.getByLabel("Room name", { exact: true }).fill("Shared Python test");
    await host.getByRole("button", { name: "Create room", exact: true }).click();
    await skipSetup(host);
    await plain(host);
    await host.getByRole("button", { name: /Team 1\/3/ }).click();
    await host.getByRole("button", { name: "Create invitation" }).click();
    const invite = await host.getByLabel("Invitation link", { exact: true }).inputValue();
    await host.getByRole("button", { name: "Close dialog" }).click();
    for (const member of pages.slice(1)) {
      await member.goto(invite);
      await skipSetup(member);
      await plain(member);
    }
    await expect(host.getByRole("button", { name: /Team 3\/3/ })).toBeVisible();
    const roomId = new URL(host.url()).pathname.split("/")[2],
      state = await contexts[0].request
        .get(`http://localhost:8787/api/v2/rooms/${roomId}/state`)
        .then((r) => r.json());
    expect(state.title).toBe("Shared Python test");
    expect(state.files).toHaveLength(1);
    expect(state).not.toHaveProperty("chat");
    expect(state).not.toHaveProperty("cipher");
    expect(JSON.stringify(state)).not.toContain("encrypted");
  } finally {
    await Promise.all(contexts.map((c) => c.close()));
  }
});
