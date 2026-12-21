import { expect, test } from "@playwright/test";

test("shows export columns, timezone preview, and integrity checksums", async ({ page }) => {
  await page.goto("/transactions");

  await expect(page.getByRole("heading", { name: "Export preview" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Integrity checksum" })).toBeVisible();
  await expect(page.getByText(/Algorithm: SHA-256/)).toBeVisible();

  const timezone = page.getByLabel("Export timezone");
  await timezone.selectOption("Asia/Tokyo");
  await expect(page.getByText(/Timestamp example \(attempt_created_at\)/)).toContainText(
    "Asia/Tokyo"
  );

  await expect(page.getByRole("checkbox", { name: /Payment hash/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Copy JSON checksum" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy CSV checksum" })).toBeVisible();
});
