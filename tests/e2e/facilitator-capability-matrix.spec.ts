import { expect, test } from "@playwright/test";

test.describe("facilitator capability comparison matrix", () => {
  test("restores selection from the URL and compares capabilities", async ({ page }) => {
    await page.goto("/operators?facilitators=demo-secondary");

    await expect(
      page.getByRole("heading", { name: "Facilitator capability matrix" })
    ).toBeVisible();
    const primary = page.getByLabel("Compare Primary demo facilitator");
    const secondary = page.getByLabel("Compare Secondary demo facilitator");
    await expect(secondary).toBeChecked();
    await expect(primary).not.toBeChecked();
    await expect(page.getByText("stale").first()).toBeVisible();
    await expect(page.getByText(/synthetic demo facilitator response/).first()).toBeVisible();

    await primary.click();
    await expect(primary).toBeChecked();
    expect(new URL(page.url()).searchParams.get("facilitators")).toBeNull();

    const dimensions = await page.evaluate(() => ({
      bodyClientWidth: document.body.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth
    }));
    expect(dimensions.bodyScrollWidth).toBeLessThanOrEqual(dimensions.bodyClientWidth);
    expect(dimensions.bodyClientWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  });
});
