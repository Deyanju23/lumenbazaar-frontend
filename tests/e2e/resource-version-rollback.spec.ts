import { expect, test } from "@playwright/test";

test.describe("seller resource version rollback", () => {
  test("compares versions and refreshes the list after confirmed rollback", async ({ page }) => {
    await page.goto("/seller/resources");

    await page.getByRole("button", { name: "Rollback Paid Weather API" }).click();
    const dialog = page.getByRole("dialog", { name: "Confirm resource rollback" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Target version:/)).toBeVisible();
    await expect(dialog.getByText(/Field-level diff for target version/)).toBeVisible();
    await expect(dialog.getByText("Current version · not eligible for rollback")).toBeVisible();

    const confirm = dialog.getByRole("button", { name: "Confirm rollback" });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole("checkbox", { name: /Confirm rollback to version/ }).check();
    await expect(confirm).toBeEnabled();

    await confirm.click();
    await expect(page.getByText(/was rolled back to version/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Rollback Paid Weather API (previous)" })
    ).toBeVisible();

    const dimensions = await page.evaluate(() => ({
      bodyClientWidth: document.body.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth
    }));
    expect(dimensions.bodyScrollWidth).toBeLessThanOrEqual(dimensions.bodyClientWidth);
    expect(dimensions.bodyClientWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  });
});
