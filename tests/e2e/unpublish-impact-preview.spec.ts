import { expect, test } from "@playwright/test";

test("previews unpublish impact before changing resource state", async ({ page }) => {
  await page.goto("/seller/resources");

  await page.getByRole("button", { name: /Disable Paid Weather API/i }).click();
  await expect(page.getByRole("heading", { name: "Unpublish impact preview" })).toBeVisible();
  await expect(
    page.getByText("This resource is active and will stop being offered to buyers.")
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh preview" })).toBeVisible();

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("cell", { exact: true, name: "active" })).toBeVisible();
});
