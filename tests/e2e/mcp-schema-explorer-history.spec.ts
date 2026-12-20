import { expect, test } from "@playwright/test";

test.describe("MCP schema explorer and invocation history", () => {
  test("searches schemas, records a redacted preview, and clears history", async ({ page }) => {
    await page.goto("/playground");

    await expect(page.getByRole("heading", { name: "MCP tool inspector" })).toBeVisible();
    await expect(page.getByText("input.q")).toBeVisible();

    const search = page.getByLabel("Search tools and schema properties");
    await search.fill("limit");
    await expect(page.getByText("Search matches")).toBeVisible();

    await search.fill("inspect_resource");
    await page.getByRole("button", { name: "inspect_resource" }).click();
    await page.getByRole("button", { name: "Generate example" }).click();
    await expect(page.getByText("Local example")).toBeVisible();

    await page.getByRole("button", { name: "Record preview" }).click();
    await expect(page.getByText(/Saved a redacted local preview/i)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reopen inspect_resource preview" })
    ).toBeVisible();

    await page.getByRole("button", { name: "Reopen inspect_resource preview" }).click();
    await expect(page.getByText(/Reopening history never invokes the tool/i)).toBeVisible();

    const stored = await page.evaluate(() =>
      window.localStorage.getItem("lumenbazaar.mcp.invocation-history.v1")
    );
    expect(stored).not.toBeNull();
    expect(stored).not.toMatch(/authorization|signature|secret/i);

    await page.getByRole("button", { name: "Clear history" }).click();
    await expect(page.getByText(/No local MCP invocation history/i)).toBeVisible();
    expect(
      await page.evaluate(() =>
        window.localStorage.getItem("lumenbazaar.mcp.invocation-history.v1")
      )
    ).toBeNull();

    const dimensions = await page.evaluate(() => ({
      bodyClientWidth: document.body.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      viewportWidth: window.innerWidth
    }));
    expect(dimensions.bodyScrollWidth).toBeLessThanOrEqual(dimensions.bodyClientWidth);
    expect(dimensions.bodyClientWidth).toBeLessThanOrEqual(dimensions.viewportWidth);
  });
});
