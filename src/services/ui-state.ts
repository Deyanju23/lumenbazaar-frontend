import { ApiClientError } from "@/services/api/client";
import {
  DEFAULT_EXPORT_COLUMNS,
  EXPORT_TIMEZONES,
  resolveExportColumns
} from "@/services/payments";

export type UiErrorState = {
  code: string;
  description: string;
  requestId?: string;
  title: string;
};

export type EmptyCollection = "conformance" | "payments" | "resources";

export function normalizeUiError(
  error: unknown,
  fallback: {
    code?: string;
    description: string;
    title: string;
  }
): UiErrorState {
  if (error instanceof ApiClientError) {
    return {
      code: error.code,
      description: error.message,
      requestId: error.requestId,
      title: fallback.title
    };
  }

  if (error instanceof Error) {
    return {
      code: fallback.code ?? "REQUEST_FAILED",
      description: error.message,
      title: fallback.title
    };
  }

  return {
    code: fallback.code ?? "REQUEST_FAILED",
    description: fallback.description,
    title: fallback.title
  };
}

export function emptyStateForCollection(collection: EmptyCollection) {
  switch (collection) {
    case "conformance":
      return {
        description: "Run the backend conformance suite to publish reviewer-facing evidence.",
        title: "No conformance run available"
      };
    case "payments":
      return {
        description: "Verification and settlement activity will appear after paid requests run.",
        title: "No payment attempts loaded"
      };
    case "resources":
      return {
        description:
          "Publish a resource or broaden the filters to include draft and inactive items.",
        title: "No resources loaded"
      };
  }
}

export function redactSensitivePaymentData(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitivePaymentData(item));
  }

  if (typeof value !== "object" || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      isSensitivePaymentKey(key) ? "[redacted]" : redactSensitivePaymentData(entry)
    ])
  );
}

export function isSensitivePaymentKey(key: string) {
  const normalized = key.toLowerCase();

  return [
    "apikey",
    "api_key",
    "authorization",
    "bearer",
    "cookie",
    "credential",
    "mnemonic",
    "password",
    "paymentpayload",
    "privatekey",
    "secret",
    "seed",
    "signature",
    "signedxdr",
    "token",
    "walletaddress",
    "xdr"
  ].some((sensitiveKey) => normalized.includes(sensitiveKey));
}

/**
 * Draft fields a seller can edit. Timestamps and internal status are excluded so
 * autosave bookkeeping never counts as an unsaved change.
 */
export const MEANINGFUL_DRAFT_FIELDS = [
  "name",
  "description",
  "type",
  "url",
  "routeTemplate",
  "network",
  "assetCode",
  "assetIssuer",
  "amount",
  "payTo",
  "inputSchema",
  "outputSchema",
  "extensions"
] as const;

export type ComparableDraft = Partial<Record<(typeof MEANINGFUL_DRAFT_FIELDS)[number], unknown>>;

/**
 * Lists the editable fields whose values differ from the saved baseline.
 * Whitespace-only string edits and key ordering in nested schemas are ignored,
 * so a warning is only shown for changes a seller would recognize.
 */
export function meaningfulDraftChanges(
  draft: ComparableDraft | null | undefined,
  baseline: ComparableDraft | null | undefined
): string[] {
  return MEANINGFUL_DRAFT_FIELDS.filter(
    (field) => stableValue(draft?.[field]) !== stableValue(baseline?.[field])
  );
}

export function hasMeaningfulDraftChanges(
  draft: ComparableDraft | null | undefined,
  baseline: ComparableDraft | null | undefined
): boolean {
  return meaningfulDraftChanges(draft, baseline).length > 0;
}

export const TRANSACTION_EXPORT_PREFERENCES_KEY =
  "lumenbazaar.frontend.transaction-export-preferences.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export type TransactionExportPreferences = {
  columns: string[];
  timezone: string;
};

export const DEFAULT_TRANSACTION_EXPORT_PREFERENCES: TransactionExportPreferences = {
  columns: [...DEFAULT_EXPORT_COLUMNS],
  timezone: "UTC"
};

function normalizeTimezonePreference(timezone: unknown): string {
  return typeof timezone === "string" && (EXPORT_TIMEZONES as readonly string[]).includes(timezone)
    ? timezone
    : "UTC";
}

/**
 * Loads non-sensitive export display preferences from local storage.
 * Only allowlisted column IDs and known timezones are accepted; anything else
 * falls back to safe defaults.
 */
export function loadTransactionExportPreferences(
  storage: StorageLike | undefined = browserStorage()
): TransactionExportPreferences {
  const raw = storage?.getItem(TRANSACTION_EXPORT_PREFERENCES_KEY);

  if (raw === null || raw === undefined) {
    return {
      columns: [...DEFAULT_TRANSACTION_EXPORT_PREFERENCES.columns],
      timezone: DEFAULT_TRANSACTION_EXPORT_PREFERENCES.timezone
    };
  }

  try {
    const parsed = JSON.parse(raw) as { columns?: unknown; timezone?: unknown };
    const columns = Array.isArray(parsed.columns)
      ? resolveExportColumns(
          parsed.columns.filter((item): item is string => typeof item === "string")
        )
      : [...DEFAULT_TRANSACTION_EXPORT_PREFERENCES.columns];

    return {
      columns,
      timezone: normalizeTimezonePreference(parsed.timezone)
    };
  } catch {
    return {
      columns: [...DEFAULT_TRANSACTION_EXPORT_PREFERENCES.columns],
      timezone: DEFAULT_TRANSACTION_EXPORT_PREFERENCES.timezone
    };
  }
}

/**
 * Persists only display preferences: allowlisted export columns and timezone.
 * Sensitive identifiers can never be stored or enabled.
 */
export function saveTransactionExportPreferences(
  preferences: TransactionExportPreferences,
  storage: StorageLike | undefined = browserStorage()
): TransactionExportPreferences {
  const sanitized: TransactionExportPreferences = {
    columns: resolveExportColumns(preferences.columns),
    timezone: normalizeTimezonePreference(preferences.timezone)
  };

  storage?.setItem(TRANSACTION_EXPORT_PREFERENCES_KEY, JSON.stringify(sanitized));
  return sanitized;
}

function browserStorage(): StorageLike | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }

  return window.localStorage;
}

function stableValue(value: unknown): string {
  return JSON.stringify(normalizeComparableValue(value)) ?? "undefined";
}

function normalizeComparableValue(value: unknown): unknown {
  if (value === undefined) {
    return null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  }

  if (Array.isArray(value)) {
    return value.map(normalizeComparableValue);
  }

  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((key) => [key, normalizeComparableValue((value as Record<string, unknown>)[key])])
    );
  }

  return value;
}
