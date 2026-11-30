import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
const base = "http://localhost:8787";
const accounts = JSON.parse(await readFile("test-results/private-fixtures.local.json", "utf8"));

async function signIn(context, account) {
  if (account.session) await context.addCookies([{ name: "cn_account", value: account.session, url: base }]);
  else {
    const response = await context.request.post(base + "/api/v2/auth/password/login", {
      headers: { Origin: base },
      data: { email: account.email, password: account.password },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
  }
  const page = await context.newPage();
  await page.goto(base + "/rooms");
  await expect(page.getByRole("heading", { name: /Welcome,/ })).toBeVisible({ timeout: 45000 });
  return page;
}

async function openWorkspace(page) {
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.getByRole("heading", { name: "A tutor that stays with you." })).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole("button", { name: "Continue without AI" }).click();
  await expect(page.getByText("All changes saved", { exact: true })).toBeVisible({ timeout: 30000 });
}

async function remoteParticipantCount(page) {
  return page
    .locator(".yRemoteSelection")
    .evaluateAll(
      (nodes) =>
        new Set(
          nodes.flatMap((node) => [...node.classList].filter((name) => name.startsWith("yRemoteSelection-"))),
        ).size,
    );
}

test("CodeNest themes, responsive shell, tooltips and three-client Monaco presence", async ({ browser }) => {
  test.setTimeout(300000);
  const contexts = await Promise.all(
    accounts.slice(0, 3).map(() => browser.newContext({ viewport: { width: 1440, height: 950 } })),
  );
  const pages = await Promise.all(contexts.map((context, index) => signIn(context, accounts[index])));
  const errors = [];
  pages.forEach((page) => page.on("pageerror", (error) => errors.push(error.message)));
  try {
    const host = pages[0];
    await host.getByLabel("Room name", { exact: true }).fill("Presence and theme verification");
    await openWorkspace(host);
    const roomId = new URL(host.url()).pathname.split("/")[2];
    const inviteResponse = await contexts[0].request.post(`${base}/api/v2/rooms/${roomId}/invite`, {
      headers: { Origin: base },
      data: {},
    });
    const { invite } = await inviteResponse.json();
    await Promise.all(
      pages.slice(1).map(async (page) => {
        await page.goto(`${base}/room/${roomId}#invite=${invite}`);
        const skip = page.getByRole("button", { name: "Continue without AI" });
        const saved = page.getByText("All changes saved", { exact: true });
        await expect(skip.or(saved)).toBeVisible({ timeout: 45000 });
        if (await skip.isVisible()) await skip.click();
        await expect(saved).toBeVisible({ timeout: 30000 });
      }),
    );

    const toggle = host.getByRole("button", { name: /^Theme:/ });
    await toggle.focus();
    await expect(host.getByRole("tooltip")).toContainText("Theme:");
    await expect(toggle).toHaveAttribute("aria-describedby", /.+/);
    await toggle.press("Escape");
    await expect(host.getByRole("tooltip")).toHaveCount(0);
    for (
      let attempt = 0;
      attempt < 4 && (await host.locator("html").getAttribute("data-cn-theme-preference")) !== "dark";
      attempt++
    ) {
      const preference = await host.locator("html").getAttribute("data-cn-theme-preference");
      const next = { dark: "system", light: "dark", system: "light" }[preference];
      await host.getByRole("button", { name: `Theme: ${preference}. Switch to ${next}` }).click();
      await expect(host.locator("html")).toHaveAttribute("data-cn-theme-preference", next);
    }
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme-preference", "dark");
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme", "dark");
    await expect(host.locator("body")).toHaveCSS("background-color", "rgb(13, 20, 27)");
    await host.getByRole("button", { name: "Theme: dark. Switch to light" }).click();
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme", "light");
    await expect(host.locator("body")).toHaveCSS("background-color", "rgb(238, 242, 244)");
    await host.getByRole("button", { name: "Theme: light. Switch to system" }).click();
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme-preference", "system");
    await host.emulateMedia({ colorScheme: "dark" });
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme", "dark");
    await host.emulateMedia({ colorScheme: "light" });
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme", "light");
    await host.screenshot({ path: "test-results/codenest-light.png", fullPage: true });
    await host.getByRole("button", { name: "Theme: system. Switch to dark" }).click();
    await expect(host.locator("html")).toHaveAttribute("data-cn-theme", "dark");

    for (const page of pages) await expect(page.locator(".monaco-editor")).toBeVisible({ timeout: 45000 });
    await expect(host.locator(".cn-topbar .cn-avatar.has-color")).toHaveCount(3);
    const identities = await host.locator(".cn-topbar .cn-avatar.has-color").evaluateAll((nodes) =>
      nodes.map((node) => ({
        name: node.title.split(" · ")[0],
        color: getComputedStyle(node).getPropertyValue("--cn-avatar-color").trim(),
      })),
    );
    const colors = identities.map((identity) => identity.color);
    expect(new Set(colors).size).toBe(3);

    const editors = await Promise.all(pages.map((page) => page.locator(".monaco-editor textarea")));
    await pages[0].locator(".monaco-editor").click({ position: { x: 180, y: 90 } });
    await expect(editors[0]).toBeFocused();
    await editors[0].press("Control+Home");
    await editors[0].press("ArrowDown");
    await editors[0].press("ArrowDown");
    await editors[0].press("ArrowRight");
    await editors[0].press("ArrowRight");
    await editors[0].press("Shift+ArrowRight");
    await editors[0].press("Shift+ArrowRight");
    await editors[0].press("Shift+ArrowRight");
    await pages[1].locator(".monaco-editor").click({ position: { x: 180, y: 90 } });
    await expect(editors[1]).toBeFocused();
    await editors[1].press("Control+Home");
    await editors[1].press("ArrowDown");
    await editors[1].press("ArrowDown");
    await editors[1].press("ArrowDown");
    await editors[1].press("ArrowRight");
    await pages[2].locator(".monaco-editor").click({ position: { x: 180, y: 90 } });
    await expect(editors[2]).toBeFocused();
    await editors[2].press("Control+Home");
    await editors[2].press("ArrowDown");
    await editors[2].press("ArrowDown");
    await editors[2].press("ArrowDown");
    await editors[2].press("ArrowDown");
    await editors[2].press("ArrowRight");
    await editors[2].press("ArrowRight");

    await expect.poll(() => remoteParticipantCount(pages[2]), { timeout: 20000 }).toBe(2);
    await expect.poll(() => remoteParticipantCount(pages[1]), { timeout: 20000 }).toBe(2);
    for (const page of pages) {
      const selections = await page.locator(".yRemoteSelection").evaluateAll((nodes) =>
        nodes.map((node) => ({
          color: getComputedStyle(node).backgroundColor,
          participant: [...node.classList].find((name) => name.startsWith("yRemoteSelection-")),
        })),
      );
      const colors = new Map(selections.map((item) => [item.participant, item.color]));
      expect(colors.size).toBe(2);
      expect(new Set(colors.values()).size).toBe(2);
    }

    const boxes = await pages[2].locator(".yRemoteSelection").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, classes: node.className };
      }),
    );
    const box = boxes.find((item) => item.width > 0);
    if (!box) throw Error("Remote selection has no hoverable width.");
    await pages[2].mouse.move(box.x + Math.max(1, box.width / 2), box.y + Math.min(4, box.height / 2));
    await expect(pages[2].locator(".cn-cursor-label")).toBeVisible({ timeout: 10000 });
    await expect(pages[2].locator(".cn-cursor-label")).toHaveText(/Ada Test|Lin Test/);

    const heads = await pages[2].locator('[class*="yRemoteSelectionHead-"]').evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.x, y: rect.y, height: rect.height };
      }),
    );
    const head = heads.find((item) => item.height > 0);
    if (!head) throw Error("Remote cursor has no hover target.");
    await pages[2].mouse.move(head.x + 1, head.y + Math.min(4, head.height / 2));
    await expect(pages[2].locator(".cn-cursor-label")).toBeVisible({ timeout: 10000 });

    await editors[2].press("Control+End");
    await editors[2].pressSequentially("# LIVE PRESENCE CHECK");
    await expect
      .poll(async () => editors[0].inputValue(), { timeout: 20000 })
      .toContain("LIVE PRESENCE CHECK");
    await editors[2].press("Control+z");
    await expect
      .poll(async () => editors[0].inputValue(), { timeout: 20000 })
      .not.toContain("LIVE PRESENCE CHECK");
    await editors[2].press("Control+y");
    await expect
      .poll(async () => editors[0].inputValue(), { timeout: 20000 })
      .toContain("LIVE PRESENCE CHECK");
    await editors[1].press("Control+Home");
    await editors[1].press("Shift+ArrowDown");

    await host.locator(".cn-editor-choice").click();
    await expect(host.locator(".cn-participant-chip")).toHaveCount(2, { timeout: 15000 });
    await expect(host.getByText("Plain editor · positions listed here", { exact: true })).toBeVisible();
    await expect.poll(() => remoteParticipantCount(pages[2]), { timeout: 20000 }).toBe(1);
    const peers = await host.locator(".cn-participant-chip").evaluateAll((nodes) =>
      nodes.map((node) => ({
        name: node.querySelector("strong").textContent,
        color: getComputedStyle(node).getPropertyValue("--cn-participant-color").trim(),
      })),
    );
    expect(peers.map((peer) => peer.name).sort()).toEqual(["Lin Test", "Sam Test"]);
    expect(peers.find((peer) => peer.name === "Lin Test")?.color).toBe(
      identities.find((identity) => identity.name === "Lin Test")?.color,
    );
    expect(peers.find((peer) => peer.name === "Sam Test")?.color).toBe(
      identities.find((identity) => identity.name === "Sam Test")?.color,
    );
    await host.locator(".cn-editor-choice").click();
    await expect(host.locator(".monaco-editor")).toBeVisible({ timeout: 45000 });
    await host.locator(".cn-editor-settings summary").click();
    await host.getByRole("button", { name: "Minimap", exact: true }).click();
    await expect(host.getByRole("button", { name: "Minimap", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await host.locator(".cn-editor-settings summary").click();

    await editors[0].press("Control+Home");
    await editors[0].press("ArrowDown");
    await expect.poll(() => remoteParticipantCount(pages[2]), { timeout: 20000 }).toBe(2);
    await pages[1].close();
    await expect.poll(() => remoteParticipantCount(pages[2]), { timeout: 20000 }).toBe(1);

    await pages[2].reload();
    await expect(pages[2].locator(".monaco-editor")).toBeVisible({ timeout: 45000 });
    await expect(pages[2].getByText("All changes saved", { exact: true })).toBeVisible({ timeout: 30000 });
    await expect.poll(() => remoteParticipantCount(pages[2]), { timeout: 20000 }).toBe(1);
    await pages[2].locator(".cn-editor-choice").click();
    await expect(pages[2].locator(".cn-participant-chip")).toHaveCount(1, { timeout: 15000 });
    await expect(pages[2].locator(".cn-participant-chip")).toContainText("Ada Test");
    await expect.poll(() => remoteParticipantCount(host), { timeout: 20000 }).toBe(0);

    for (const width of [390, 320]) {
      await host.setViewportSize({ width, height: 844 });
      await expect(host.locator(".cn-run")).toBeVisible();
      expect(
        await host.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBeTruthy();
      if (width === 390)
        await host.screenshot({ path: "test-results/codenest-mobile-390.png", fullPage: true });
    }
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
