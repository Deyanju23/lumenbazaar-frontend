import { expect, test } from "@playwright/test";

test("reopens the same schema field from a copied fragment and ignores invalid fragments", async ({
  page
}) => {
  await page.goto("/resources/resource_weather_lagos#schema-input=/properties/city");

  const cityRow = page.locator(
    '[data-schema-section="input"] [data-schema-pointer="/properties/city"]'
  );
  await expect(cityRow).toBeVisible();
  await expect(cityRow).toBeFocused();
  await expect(cityRow).toHaveAttribute("aria-selected", "true");

  await page.goto("/resources/resource_weather_lagos#schema-input=/properties/not-real");
  await expect(
    page.locator('[data-schema-section="input"] [data-schema-pointer="/properties/city"]')
  ).toBeVisible();
  await expect(page.locator('[aria-selected="true"]')).toHaveCount(0);
});

test("shows operator dependency latency states in demo mode", async ({ page }) => {
  await page.goto("/operators/health");

  await expect(page.getByText("Dependency latency")).toBeVisible();
  const redis = page.locator('[data-latency-dependency="Redis"]');
  await expect(redis).toContainText("0 ms");
  await expect(redis).toContainText("Healthy");
});
