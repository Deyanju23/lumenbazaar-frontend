import { describe, expect, it } from "vitest";

import {
  DEFAULT_TRANSACTION_EXPORT_PREFERENCES,
  loadTransactionExportPreferences,
  saveTransactionExportPreferences,
  TRANSACTION_EXPORT_PREFERENCES_KEY
} from "./ui-state";

function memoryStorage(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));

  return {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    values
  };
}

describe("transaction export preferences", () => {
  it("persists only non-sensitive display preferences", () => {
    const storage = memoryStorage();

    const saved = saveTransactionExportPreferences(
      {
        columns: ["attempt_id", "seller_id", "payment_hash", "signature", "secret"],
        timezone: "Asia/Tokyo"
      },
      storage
    );

    expect(saved.columns).toEqual(["attempt_id", "amount", "status", "seller_id"]);
    expect(saved.timezone).toBe("Asia/Tokyo");
    expect(storage.getItem(TRANSACTION_EXPORT_PREFERENCES_KEY)).toBe(JSON.stringify(saved));
    expect(storage.getItem(TRANSACTION_EXPORT_PREFERENCES_KEY)).not.toContain("payment_hash");
    expect(storage.getItem(TRANSACTION_EXPORT_PREFERENCES_KEY)).not.toContain("signature");
    expect(loadTransactionExportPreferences(storage)).toEqual(saved);
  });

  it("falls back to safe defaults for invalid stored data", () => {
    const storage = memoryStorage({
      [TRANSACTION_EXPORT_PREFERENCES_KEY]: JSON.stringify({
        columns: ["payment_hash", "secret"],
        timezone: "Not/A_Timezone"
      })
    });

    const loaded = loadTransactionExportPreferences(storage);

    expect(loaded.columns).toEqual(DEFAULT_TRANSACTION_EXPORT_PREFERENCES.columns);
    expect(loaded.timezone).toBe("UTC");

    expect(
      loadTransactionExportPreferences(memoryStorage({ [TRANSACTION_EXPORT_PREFERENCES_KEY]: "{" }))
    ).toEqual(DEFAULT_TRANSACTION_EXPORT_PREFERENCES);
  });
});
