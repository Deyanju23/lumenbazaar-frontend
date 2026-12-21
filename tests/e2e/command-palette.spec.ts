import { expect, test } from "@playwright/test";

test("command palette navigates primary routes and ignores editable fields", async ({ page }) => {
  await page.goto("/");

  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();

  await page.getByRole("combobox", { name: "Search commands" }).fill("transactions");
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/transactions/);
  await expect(page.getByRole("heading", { name: "Transactions" })).toBeVisible();

  await page.goto("/explore");
  await page.getByLabel("Search resources").focus();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);
});

test("command palette closes with Escape and restores focus", async ({ page }) => {
  await page.goto("/");
  const trigger = page.getByRole("button", { name: /Open command palette/i });
  await trigger.focus();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
