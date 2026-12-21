import { describe, expect, it } from "vitest";

import { sha256Hex } from "@/lib/checksum";

import {
  buildTransactionExportPreview,
  canonicalReceiptExportBytes,
  computeExportChecksum,
  DEFAULT_EXPORT_COLUMNS,
  exportToCSV,
  exportToJSON,
  formatExportTimestamp,
  loadPaymentActivity,
  RECEIPT_EXPORT_COLUMNS,
  resolveExportColumns,
  type PaymentActivity
} from "./payments";

function fixedActivities(): PaymentActivity[] {
  return loadPaymentActivity({}, "demo");
}

describe("transaction export columns and timezone previews", () => {
  it("preview columns match exported JSON keys and CSV header order", () => {
    const activities = fixedActivities();
    const selected = ["ledger", "attempt_id", "seller_id", "status", "amount"];
    const preview = buildTransactionExportPreview({
      activities,
      columns: selected,
      timezone: "UTC"
    });

    expect(preview.columns.map((column) => column.id)).toEqual([
      "attempt_id",
      "amount",
      "status",
      "seller_id",
      "ledger"
    ]);
    expect(preview.rowCount).toBe(activities.length);

    const json = JSON.parse(
      exportToJSON(activities, {}, "demo", { columns: selected, timezone: "UTC" })
    );
    expect(Object.keys(json.records[0])).toEqual(preview.columns.map((column) => column.id));

    const csv = exportToCSV(activities, {}, "demo", { columns: selected, timezone: "UTC" });
    const header = csv.split("\n").find((line) => line.startsWith("attempt_id,"));
    expect(header).toBe(preview.columns.map((column) => column.id).join(","));
  });

  it("never enables sensitive fields and keeps required columns", () => {
    const resolved = resolveExportColumns(["payment_hash", "pay_to", "secret", "seller_id"]);

    expect(resolved).toContain("attempt_id");
    expect(resolved).toContain("amount");
    expect(resolved).toContain("status");
    expect(resolved).toContain("seller_id");
    expect(resolved).not.toContain("payment_hash");
    expect(resolved).not.toContain("pay_to");
    expect(resolved).not.toContain("secret");
    expect(resolveExportColumns([])).toEqual([...DEFAULT_EXPORT_COLUMNS]);
  });

  it("updates the timestamp example and export timestamps for the selected timezone", () => {
    const activities = fixedActivities();
    const utc = buildTransactionExportPreview({ activities, timezone: "UTC" });
    const tokyo = buildTransactionExportPreview({ activities, timezone: "Asia/Tokyo" });

    expect(utc.timestampExample).toContain("(UTC)");
    expect(tokyo.timestampExample).toContain("(Asia/Tokyo)");
    expect(tokyo.timestampExample).not.toBe(utc.timestampExample);

    const createdAt = activities[0]!.attempt.createdAt;
    expect(formatExportTimestamp(createdAt, "UTC")).not.toBe(
      formatExportTimestamp(createdAt, "Asia/Tokyo")
    );

    const json = JSON.parse(
      exportToJSON(activities, {}, "demo", {
        columns: ["attempt_id", "attempt_created_at"],
        timezone: "Asia/Tokyo"
      })
    );
    expect(json.records[0].attempt_created_at).toContain("(Asia/Tokyo)");
  });

  it("shows redaction information and row counts for empty and large result sets", () => {
    const activities = fixedActivities();
    const emptyPreview = buildTransactionExportPreview({ activities: [], timezone: "UTC" });
    expect(emptyPreview.rowCount).toBe(0);
    expect(emptyPreview.redactionSummary).toContain("Payment hash");
    expect(emptyPreview.redactionSummary).toContain("Signature");

    const large: PaymentActivity[] = Array.from({ length: 150 }, (_, index) => ({
      ...activities[0]!,
      attempt: { ...activities[0]!.attempt, id: `attempt_large_${index}` }
    }));
    const largePreview = buildTransactionExportPreview({ activities: large, timezone: "UTC" });
    expect(largePreview.rowCount).toBe(150);

    const emptyJson = JSON.parse(
      exportToJSON([], {}, "demo", { columns: ["attempt_id"], exportTimestamp: "fixed" })
    );
    expect(emptyJson.records).toEqual([]);
    expect(emptyJson.metadata.pageInfo.recordsOnThisPage).toBe(0);

    const largeCsv = exportToCSV(large, {}, "demo", { columns: ["attempt_id"], timezone: "UTC" });
    const dataLines = largeCsv
      .trim()
      .split("\n")
      .filter((line) => line.startsWith("attempt_large_"));
    expect(dataLines).toHaveLength(150);
  });
});

describe("receipt export integrity checksums", () => {
  it("computes deterministic SHA-256 digests over the exact downloaded bytes", () => {
    const activities = fixedActivities();
    const options = {
      columns: ["attempt_id", "amount", "status"],
      exportTimestamp: "2026-12-21T00:00:00.000Z",
      timezone: "UTC"
    };
    const first = exportToJSON(activities, {}, "demo", options);
    const second = exportToJSON(activities, {}, "demo", options);

    expect(first).toBe(second);
    const checksum = computeExportChecksum(first);
    expect(checksum.algorithm).toBe("SHA-256");
    expect(checksum.digest).toBe(sha256Hex(first));
    expect(computeExportChecksum(second).digest).toBe(checksum.digest);
  });

  it("changes the digest when any exported field changes", () => {
    const activities = fixedActivities();
    const options = { exportTimestamp: "2026-12-21T00:00:00.000Z", timezone: "UTC" };
    const baseline = computeExportChecksum(exportToJSON(activities, {}, "demo", options)).digest;

    const changed: PaymentActivity[] = [
      {
        ...activities[0]!,
        attempt: { ...activities[0]!.attempt, amount: "999.0000" }
      },
      ...activities.slice(1)
    ];
    const changedDigest = computeExportChecksum(exportToJSON(changed, {}, "demo", options)).digest;

    expect(changedDigest).not.toBe(baseline);
    expect(computeExportChecksum(exportToCSV(activities, {}, "demo", options)).digest).not.toBe(
      computeExportChecksum(exportToJSON(activities, {}, "demo", options)).digest
    );
  });

  it("produces deterministic canonical sanitized export bytes", () => {
    const activities = fixedActivities();
    const first = canonicalReceiptExportBytes(activities, {
      columns: RECEIPT_EXPORT_COLUMNS.map((column) => column.id),
      timezone: "UTC"
    });
    const second = canonicalReceiptExportBytes(activities, {
      columns: [...RECEIPT_EXPORT_COLUMNS.map((column) => column.id)].reverse(),
      timezone: "UTC"
    });

    expect(first).toBe(second);
    expect(computeExportChecksum(first).digest).toMatch(/^[a-f0-9]{64}$/);
  });
});
