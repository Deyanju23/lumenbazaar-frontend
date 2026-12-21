"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Filter,
  Loader2,
  ReceiptText,
  X
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { tryFormatAmount } from "@/lib/amount-formatter";
import {
  buildTransactionExportPreview,
  computeExportChecksum,
  EXPORT_TIMEZONES,
  exportToCSV,
  exportToJSON,
  RECEIPT_EXPORT_COLUMNS,
  resolveExportColumns,
  SENSITIVE_EXPORT_FIELDS
} from "@/services/payments";
import {
  loadTransactionExportPreferences,
  saveTransactionExportPreferences
} from "@/services/ui-state";
import { triggerExport } from "@/lib/export-utils";
import { DiagnosticBundlePanel } from "@/components/transactions/diagnostic-bundle-panel";
import { SavedViews } from "@/components/transactions/saved-views";
import { TransactionDetailPanel } from "@/components/transactions/transaction-detail-panel";
import { RetryComparison } from "@/components/transactions/retry-comparison";
import { ExportMenu } from "@/components/ui/export-menu";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ColumnChooser, type ColumnOption } from "@/components/ui/column-chooser";
import { EmptyState, ErrorState } from "@/components/ui/surfaces";
import { FormattedAmountDisplay } from "@/components/ui/formatted-amount";
import type { NetworkId } from "@/config/networks";
import { isDemoMode, loadRuntimeConfig } from "@/config/runtime";
import { useCursorPagination } from "@/hooks/useCursorPagination";
import {
  explorerTransactionUrl,
  isSyntheticTransactionId,
  isValidTransactionHash,
  loadPaymentActivity,
  paymentActivityStatus,
  shortHash,
  type PaymentActivity,
  type PaymentActivityStatus
} from "@/services/payments";
import { getVisibleColumns } from "@/services/column-preferences";
import {
  parseTransactionFilterParams,
  toPaymentActivityFilters,
  validateTransactionFilters,
  withTransactionFilters,
  type TransactionFilters
} from "@/services/transaction-filters";
import { withTransactionSelection } from "@/services/transaction-detail";

const allStatuses: Array<PaymentActivityStatus | "all"> = [
  "all",
  "received",
  "verified",
  "pending",
  "settled",
  "failed"
];

// Define available columns for the transaction table
const transactionTableColumns: ColumnOption[] = [
  { id: "attempt", label: "Attempt", required: true },
  { id: "seller", label: "Seller" },
  { id: "resource", label: "Resource" },
  { id: "status", label: "Status", required: true },
  { id: "amount", label: "Amount" },
  { id: "created", label: "Created" },
  { id: "failure", label: "Failure" },
  { id: "evidence", label: "Evidence" }
];

const requiredTransactionColumns = ["attempt", "status"];

export function TransactionDashboard() {
  const mode = loadRuntimeConfig().environment;
  const demo = isDemoMode(mode);
  const searchParams = useSearchParams();
  const router = useRouter();
  const [initialFilters] = useState(
    () => parseTransactionFilterParams(new URLSearchParams(searchParams.toString())).filters
  );

  const [network, setNetwork] = useState<NetworkId | "all">(initialFilters.network ?? "all");
  const [status, setStatus] = useState<PaymentActivityStatus | "all">(
    initialFilters.status ?? "all"
  );
  const [selectedAssets, setSelectedAssets] = useState<string[]>(initialFilters.assets ?? []);
  const [selectedSellers, setSelectedSellers] = useState<string[]>(initialFilters.sellers ?? []);
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(initialFilters.dateTo ?? "");
  const [isExporting, setIsExporting] = useState(false);
  const [comparison, setComparison] = useState<[PaymentActivity, PaymentActivity] | null>(null);
  const [visibleColumns, setVisibleColumns] = useState(
    getVisibleColumns(
      "transaction-table",
      transactionTableColumns.map((c) => c.id)
    )
  );
  const [exportColumns, setExportColumns] = useState<string[]>(() =>
    RECEIPT_EXPORT_COLUMNS.map((column) => column.id)
  );
  const [exportTimezone, setExportTimezone] = useState<string>("UTC");
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [copiedDigest, setCopiedDigest] = useState<"json" | "csv" | null>(null);

  const handleColumnsChange = (newVisibleColumns: string[]) => {
    setVisibleColumns(newVisibleColumns);
  };

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const preferences = loadTransactionExportPreferences();
      setExportColumns(preferences.columns);
      setExportTimezone(preferences.timezone);
      setPreferencesReady(true);
    }, 0);

    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!preferencesReady) return;
    saveTransactionExportPreferences({ columns: exportColumns, timezone: exportTimezone });
  }, [exportColumns, exportTimezone, preferencesReady]);

  // Get unfilterable activity for filter options
  const unfilteredActivity = useMemo(
    () => (demo ? loadPaymentActivity({}, mode) : []),
    [demo, mode]
  );

  // Build and validate filters before any request is issued.
  const filterInput = useMemo<TransactionFilters>(
    () => ({
      ...(selectedAssets.length > 0 ? { assets: selectedAssets } : {}),
      ...(dateFrom === "" ? {} : { dateFrom }),
      ...(dateTo === "" ? {} : { dateTo }),
      ...(network === "all" ? {} : { network }),
      ...(selectedSellers.length > 0 ? { sellers: selectedSellers } : {}),
      ...(status === "all" ? {} : { status })
    }),
    [dateFrom, dateTo, network, selectedAssets, selectedSellers, status]
  );
  const filterValidation = useMemo(() => validateTransactionFilters(filterInput), [filterInput]);
  const validationErrors = filterValidation.success
    ? []
    : filterValidation.error.issues.map((issue) => issue.message);
  const validFilters = filterValidation.success ? filterValidation.data : undefined;

  const paginationFilters = useMemo(
    () => (validFilters ? toPaymentActivityFilters(validFilters) : {}),
    [validFilters]
  );

  const filterSignature = JSON.stringify(paginationFilters);
  const previousFilterSignatureRef = useRef(filterSignature);

  // Pagination hook for cursor-based navigation
  const {
    rows: paginatedActivity,
    isLoading,
    error,
    hasNextPage,
    hasPreviousPage,
    nextPage,
    previousPage,
    resetPagination
  } = useCursorPagination({
    queryFn: async (cursor) => {
      if (validFilters === undefined) {
        return { items: [], nextCursor: undefined, previousCursor: undefined };
      }

      const filtered = loadPaymentActivity(paginationFilters, mode);
      // In demo mode, implement simple cursor-based pagination
      const pageSize = 10;
      const allItems = filtered.sort(
        (a, b) => new Date(b.attempt.createdAt).getTime() - new Date(a.attempt.createdAt).getTime()
      );

      let startIndex = 0;
      if (cursor) {
        startIndex = parseInt(cursor, 10);
        if (isNaN(startIndex)) {
          startIndex = 0;
        }
      }

      const items = allItems.slice(startIndex, startIndex + pageSize);
      const nextCursor =
        startIndex + pageSize < allItems.length ? (startIndex + pageSize).toString() : undefined;
      const previousCursor =
        startIndex > 0 ? Math.max(0, startIndex - pageSize).toString() : undefined;

      return {
        items,
        nextCursor,
        previousCursor
      };
    },
    getKey: (item) => item.attempt.id
  });

  // Reset pagination when filters change, after the new filter set is committed.
  useEffect(() => {
    if (previousFilterSignatureRef.current === filterSignature) {
      return;
    }

    previousFilterSignatureRef.current = filterSignature;
    resetPagination();
  }, [filterSignature, resetPagination]);

  const assetOptions = useMemo(
    () => [...new Set(unfilteredActivity.map((item) => item.attempt.assetCode))],
    [unfilteredActivity]
  );

  const sellerOptions = useMemo(
    () => [
      ...new Map(
        unfilteredActivity.flatMap((item) =>
          item.seller === undefined ? [] : [[item.seller.id, item.seller] as const]
        )
      ).values()
    ],
    [unfilteredActivity]
  );

  const loadedAt = unfilteredActivity[0]?.attempt.createdAt;
  const hasFilters =
    network !== "all" ||
    status !== "all" ||
    selectedAssets.length > 0 ||
    selectedSellers.length > 0 ||
    dateFrom !== "" ||
    dateTo !== "";

  useEffect(() => {
    if (!filterValidation.success) {
      return;
    }

    const params = withTransactionFilters(
      new URLSearchParams(window.location.search),
      filterValidation.data
    );
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [filterValidation]);

  const handleClearFilters = useCallback(() => {
    setNetwork("all");
    setStatus("all");
    setSelectedAssets([]);
    setSelectedSellers([]);
    setDateFrom("");
    setDateTo("");
    resetPagination();
  }, [resetPagination]);

  const handleApplyView = useCallback(
    (filters: TransactionFilters) => {
      setNetwork(filters.network ?? "all");
      setStatus(filters.status ?? "all");
      setSelectedAssets(filters.assets ?? []);
      setSelectedSellers(filters.sellers ?? []);
      setDateFrom(filters.dateFrom ?? "");
      setDateTo(filters.dateTo ?? "");
      resetPagination();
    },
    [resetPagination]
  );

  const handleOpenTransaction = useCallback(
    (transactionId: string) => {
      const params = withTransactionSelection(
        new URLSearchParams(window.location.search),
        transactionId
      );
      router.replace(`/transactions?${params.toString()}`, { scroll: false });
    },
    [router]
  );

  const exportPreview = useMemo(
    () =>
      buildTransactionExportPreview({
        activities: paginatedActivity,
        columns: exportColumns,
        timezone: exportTimezone
      }),
    [exportColumns, exportTimezone, paginatedActivity]
  );

  const preparedExports = useMemo(() => {
    const options = {
      columns: exportColumns,
      exportTimestamp: new Date().toISOString(),
      timezone: exportTimezone
    };
    const json = exportToJSON(paginatedActivity, paginationFilters, "demo", options);
    const csv = exportToCSV(paginatedActivity, paginationFilters, "demo", options);

    return {
      csv: { checksum: computeExportChecksum(csv), content: csv },
      json: { checksum: computeExportChecksum(json), content: json }
    };
  }, [exportColumns, exportTimezone, paginatedActivity, paginationFilters]);

  const handleExportColumnToggle = (columnId: string, checked: boolean) => {
    setExportColumns((current) =>
      resolveExportColumns(
        checked ? [...current, columnId] : current.filter((id) => id !== columnId)
      )
    );
  };

  const handleCopyDigest = async (format: "json" | "csv") => {
    try {
      await navigator.clipboard.writeText(preparedExports[format].checksum.digest);
      setCopiedDigest(format);
      setTimeout(() => setCopiedDigest(null), 2000);
    } catch {
      // Clipboard access can be blocked by the browser; the digest stays visible to copy manually.
    }
  };

  const handleExportJSON = useCallback(() => {
    try {
      setIsExporting(true);
      triggerExport("json", preparedExports.json.content);
    } catch (error) {
      console.error("Export failed:", error);
    } finally {
      setIsExporting(false);
    }
  }, [preparedExports]);

  const handleExportCSV = useCallback(() => {
    try {
      setIsExporting(true);
      triggerExport("csv", preparedExports.csv.content);
    } catch (error) {
      console.error("Export failed:", error);
    } finally {
      setIsExporting(false);
    }
  }, [preparedExports]);

  if (!demo) {
    return (
      <>
        <PageHeader
          description="Inspect payment attempts, settlements, failure codes, receipts, and Stellar transaction evidence."
          title="Transactions"
        />
        <ErrorState
          code="UNSUPPORTED_CAPABILITY"
          description="A payment-attempt listing endpoint is not available in the reviewed backend contract. No demo transactions are shown in live modes."
          title="Transactions unavailable"
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        description="Inspect payment attempts, settlements, failure codes, receipts, and Stellar transaction evidence."
        title="Transactions"
      />

      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Badge tone="warning">Explicit demo data</Badge>
          {loadedAt ? (
            <Badge tone="neutral">Loaded {new Date(loadedAt).toLocaleString()}</Badge>
          ) : null}
        </div>
        <Card>
          <CardHeader className="flex flex-col gap-1">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-950">
              <Filter aria-hidden="true" className="h-5 w-5 text-teal-700" />
              Filters
            </h2>
            <p className="text-sm text-slate-600">
              Filter by network, status, asset, seller, and date.
            </p>
          </CardHeader>
          <CardBody className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Network</span>
              <select
                className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                onChange={(event) => setNetwork(event.target.value as NetworkId | "all")}
                value={network}
              >
                <option value="all">All networks</option>
                <option value="stellar:testnet">stellar:testnet</option>
                <option value="stellar:pubnet">stellar:pubnet</option>
              </select>
            </label>

            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">Status</span>
              <select
                className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                onChange={(event) => setStatus(event.target.value as PaymentActivityStatus | "all")}
                value={status}
              >
                {allStatuses.map((option) => (
                  <option key={option} value={option}>
                    {option === "all" ? "All statuses" : option}
                  </option>
                ))}
              </select>
            </label>

            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium text-slate-700">Assets</legend>
              <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded-md border border-slate-300 bg-white p-2">
                {assetOptions.length === 0 ? (
                  <span className="text-xs text-slate-500">No assets available</span>
                ) : (
                  assetOptions.map((option) => (
                    <label className="inline-flex items-center gap-2 text-sm" key={option}>
                      <input
                        checked={selectedAssets.includes(option)}
                        onChange={(event) =>
                          setSelectedAssets((current) =>
                            event.target.checked
                              ? [...current, option]
                              : current.filter((value) => value !== option)
                          )
                        }
                        type="checkbox"
                      />
                      {option}
                    </label>
                  ))
                )}
              </div>
            </fieldset>

            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium text-slate-700">Sellers</legend>
              <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto rounded-md border border-slate-300 bg-white p-2">
                {sellerOptions.length === 0 ? (
                  <span className="text-xs text-slate-500">No sellers available</span>
                ) : (
                  sellerOptions.map((seller) => (
                    <label className="inline-flex items-center gap-2 text-sm" key={seller.id}>
                      <input
                        checked={selectedSellers.includes(seller.id)}
                        onChange={(event) =>
                          setSelectedSellers((current) =>
                            event.target.checked
                              ? [...current, seller.id]
                              : current.filter((value) => value !== seller.id)
                          )
                        }
                        type="checkbox"
                      />
                      {seller.displayName}
                    </label>
                  ))
                )}
              </div>
            </fieldset>

            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">From date</span>
              <input
                className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                onChange={(event) => setDateFrom(event.target.value)}
                type="date"
                value={dateFrom}
              />
            </label>

            <label className="space-y-1 text-sm">
              <span className="font-medium text-slate-700">To date</span>
              <input
                className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                onChange={(event) => setDateTo(event.target.value)}
                type="date"
                value={dateTo}
              />
            </label>

            {validationErrors.length > 0 ? (
              <p
                className="text-sm font-medium text-red-700 md:col-span-2 xl:col-span-5"
                role="alert"
              >
                {validationErrors[0]}
              </p>
            ) : null}

            {hasFilters ? (
              <div className="md:col-span-2 xl:col-span-5">
                <Button onClick={handleClearFilters} type="button" variant="secondary">
                  <X aria-hidden="true" className="h-4 w-4" />
                  Clear filters
                </Button>
              </div>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>
            <h2 className="text-base font-semibold text-slate-950">Export preview</h2>
            <p className="mt-1 text-sm text-slate-600">
              Choose columns and a timezone before download. Display preferences are stored locally
              and never include sensitive fields.
            </p>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-700">Export columns</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {RECEIPT_EXPORT_COLUMNS.map((column) => (
                    <label className="inline-flex items-center gap-2 text-sm" key={column.id}>
                      <input
                        checked={exportColumns.includes(column.id)}
                        disabled={column.required}
                        onChange={(event) =>
                          handleExportColumnToggle(column.id, event.target.checked)
                        }
                        type="checkbox"
                      />
                      {column.label}
                      {column.required ? " (required)" : ""}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="space-y-3">
                <label className="block space-y-1 text-sm">
                  <span className="font-medium text-slate-700">Export timezone</span>
                  <select
                    aria-label="Export timezone"
                    className="min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950"
                    onChange={(event) => setExportTimezone(event.target.value)}
                    value={exportTimezone}
                  >
                    {EXPORT_TIMEZONES.map((timezone) => (
                      <option key={timezone} value={timezone}>
                        {timezone}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-sm text-slate-600">
                  Timestamp example ({exportPreview.timestampField}):{" "}
                  <span className="font-mono text-slate-900">{exportPreview.timestampExample}</span>
                </p>
                <p className="text-sm text-slate-600">
                  Rows in this export: {exportPreview.rowCount}
                </p>
                <p className="text-xs leading-5 text-slate-600">{exportPreview.redactionSummary}</p>
              </div>
            </div>

            <div>
              <h3 className="text-sm font-medium text-slate-700">Column order</h3>
              <p className="mt-1 text-sm text-slate-700">
                {exportPreview.columns.map((column) => column.label).join(" → ")}
              </p>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">
                Sensitive fields (never exported)
              </legend>
              <div className="flex flex-wrap gap-3">
                {SENSITIVE_EXPORT_FIELDS.map((field) => (
                  <label
                    className="inline-flex items-center gap-2 text-sm text-slate-500"
                    key={field.id}
                  >
                    <input
                      aria-label={`${field.label} (sensitive, cannot be exported)`}
                      checked={false}
                      disabled
                      readOnly
                      type="checkbox"
                    />
                    {field.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <section
              aria-labelledby="export-checksum-heading"
              className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3"
            >
              <h3 className="text-sm font-semibold text-slate-900" id="export-checksum-heading">
                Integrity checksum
              </h3>
              <p className="text-xs leading-5 text-slate-600">
                Algorithm: SHA-256. Each digest covers the exact downloaded bytes for its format.
                Verify the file locally after download; the bundle is never uploaded.
              </p>
              <ul className="space-y-2">
                {(["json", "csv"] as const).map((format) => (
                  <li className="flex flex-wrap items-center gap-2 text-sm" key={format}>
                    <span className="w-12 font-medium uppercase text-slate-700">{format}</span>
                    <code className="break-all rounded bg-white px-2 py-1 text-xs text-slate-900">
                      {preparedExports[format].checksum.digest}
                    </code>
                    <Button
                      aria-label={`Copy ${format.toUpperCase()} checksum`}
                      className="min-h-8 px-2 text-xs"
                      onClick={() => void handleCopyDigest(format)}
                      type="button"
                      variant="secondary"
                    >
                      {copiedDigest === format ? (
                        <Check aria-hidden="true" className="h-3.5 w-3.5" />
                      ) : (
                        <Copy aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                      {copiedDigest === format ? "Copied" : "Copy"}
                    </Button>
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-5 text-slate-600">
                Local verification: run <code>sha256sum settlement-evidence-*.json</code> (or{" "}
                <code>certutil -hashfile &lt;file&gt; SHA256</code> on Windows) and compare it with
                the digest above.
              </p>
            </section>
          </CardBody>
        </Card>

        <SavedViews filters={filterInput} onApply={handleApplyView} />

        <DiagnosticBundlePanel filters={paginationFilters} />

        {/* Error state for pagination */}
        {error ? (
          <Card>
            <CardBody className="flex items-start gap-3 bg-red-50 p-4">
              <div className="flex-1">
                <p className="text-sm font-medium text-red-900">{error.message}</p>
              </div>
              <Button onClick={resetPagination} variant="secondary">
                Start over
              </Button>
            </CardBody>
          </Card>
        ) : null}

        {paginatedActivity.length === 0 && !isLoading ? (
          <EmptyState
            title="No transactions match the filters"
            description="Clear filters or wait for verification and settlement activity to be indexed."
          />
        ) : (
          <>
            {comparison ? (
              <RetryComparison
                first={comparison[0]}
                second={comparison[1]}
                onClose={() => setComparison(null)}
              />
            ) : null}
            <Card>
              <CardHeader className="flex flex-col gap-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex-1">
                    <h2 className="text-lg font-semibold text-slate-950">Payment activity</h2>
                    <p className="text-sm text-slate-600 mt-1">
                      {paginatedActivity.length > 0
                        ? `${paginatedActivity.length} record${paginatedActivity.length !== 1 ? "s" : ""} on this page`
                        : "Loading..."}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ExportMenu
                      onExportJSON={handleExportJSON}
                      onExportCSV={handleExportCSV}
                      disabled={paginatedActivity.length === 0}
                      isLoading={isExporting}
                      tooltipLabel="Export current page as JSON or CSV"
                    />
                    <ColumnChooser
                      tableId="transaction-table"
                      columns={transactionTableColumns}
                      requiredColumnIds={requiredTransactionColumns}
                      onColumnsChange={handleColumnsChange}
                      buttonLabel="Columns"
                      storage={typeof window !== "undefined" ? window.localStorage : undefined}
                    />
                  </div>
                </div>
              </CardHeader>
              <CardBody className="relative overflow-x-auto">
                {isLoading && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-md bg-white/50 backdrop-blur-sm z-10">
                    <div className="flex items-center gap-2 text-slate-600">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span className="text-sm">Loading page...</span>
                    </div>
                  </div>
                )}
                <table className="w-full min-w-[980px] text-left text-sm">
                  <thead className="text-xs uppercase text-slate-500">
                    <tr>
                      {visibleColumns.includes("attempt") && (
                        <th className="px-3 py-2 font-medium">Attempt</th>
                      )}
                      {visibleColumns.includes("seller") && (
                        <th className="px-3 py-2 font-medium">Seller</th>
                      )}
                      {visibleColumns.includes("resource") && (
                        <th className="px-3 py-2 font-medium">Resource</th>
                      )}
                      {visibleColumns.includes("status") && (
                        <th className="px-3 py-2 font-medium">Status</th>
                      )}
                      {visibleColumns.includes("amount") && (
                        <th className="px-3 py-2 font-medium">Amount</th>
                      )}
                      {visibleColumns.includes("created") && (
                        <th className="px-3 py-2 font-medium">Created</th>
                      )}
                      {visibleColumns.includes("failure") && (
                        <th className="px-3 py-2 font-medium">Failure</th>
                      )}
                      {visibleColumns.includes("evidence") && (
                        <th className="px-3 py-2 font-medium">Evidence</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {paginatedActivity.map((item) => {
                      const session = item.receipt?.correlationId;
                      const retry = session
                        ? paginatedActivity.find(
                            (candidate) =>
                              candidate.attempt.id !== item.attempt.id &&
                              candidate.receipt?.correlationId === session
                          )
                        : undefined;
                      return (
                        <TransactionRow
                          activity={item}
                          compareWith={retry}
                          key={item.attempt.id}
                          onCompare={(other) => setComparison([item, other])}
                          onOpenTransaction={handleOpenTransaction}
                          visibleColumns={visibleColumns}
                        />
                      );
                    })}
                  </tbody>
                </table>
              </CardBody>

              {/* Pagination controls */}
              <div className="flex items-center justify-between border-t border-slate-200 px-6 py-4">
                <Button
                  onClick={previousPage}
                  disabled={!hasPreviousPage || isLoading}
                  variant="secondary"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  Previous
                </Button>

                <span className="text-sm text-slate-600">
                  {hasPreviousPage || hasNextPage ? "Paginated view" : "Only page"}
                </span>

                <Button
                  onClick={nextPage}
                  disabled={!hasNextPage || isLoading}
                  variant="secondary"
                  aria-label="Next page"
                >
                  Next
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </Card>
          </>
        )}

        <TransactionDetailPanel activities={unfilteredActivity} />
      </div>
    </>
  );
}

function TransactionRow({
  activity,
  compareWith,
  onCompare,
  onOpenTransaction,
  visibleColumns
}: {
  activity: PaymentActivity;
  compareWith?: PaymentActivity;
  onCompare: (other: PaymentActivity) => void;
  onOpenTransaction: (transactionId: string) => void;
  visibleColumns: string[];
}) {
  const status = paymentActivityStatus(activity);
  const transactionHash = activity.settlement?.transactionHash ?? activity.receipt?.transactionHash;

  // Format the amount using network-specific asset metadata
  const formattedAmount = useMemo(
    () =>
      tryFormatAmount(
        activity.attempt.amount,
        activity.attempt.assetCode,
        activity.attempt.network
      ),
    [activity.attempt.amount, activity.attempt.assetCode, activity.attempt.network]
  );

  return (
    <tr className="align-top">
      {visibleColumns.includes("attempt") && (
        <td className="px-3 py-3">
          <p className="font-medium text-slate-950">{activity.attempt.id}</p>
          <p className="mt-1 break-all text-xs text-slate-500">
            {shortHash(activity.attempt.paymentHash)}
          </p>
          <button
            className="mt-2 inline-flex text-xs font-medium text-teal-700 hover:text-teal-900"
            data-transaction-id={activity.attempt.id}
            onClick={() => onOpenTransaction(activity.attempt.id)}
            type="button"
          >
            View details
          </button>
          {compareWith ? (
            <button
              className="ml-3 mt-2 text-xs font-medium text-indigo-700"
              onClick={() => onCompare(compareWith)}
              type="button"
            >
              Compare same-session retry
            </button>
          ) : null}
        </td>
      )}
      {visibleColumns.includes("seller") && (
        <td className="px-3 py-3">
          <p className="font-medium text-slate-800">
            {activity.seller?.displayName ?? activity.attempt.sellerId}
          </p>
          <p className="mt-1 break-all text-xs text-slate-500">{activity.seller?.domain}</p>
        </td>
      )}
      {visibleColumns.includes("resource") && (
        <td className="px-3 py-3">
          {activity.resource ? (
            <Link
              className="font-medium text-teal-700 hover:text-teal-900"
              href={`/resources/${activity.resource.id}`}
            >
              {activity.resource.name}
            </Link>
          ) : (
            <span className="text-slate-500">{activity.attempt.resourceId}</span>
          )}
          <p className="mt-1 text-xs text-slate-500">{activity.resource?.type ?? "unknown"}</p>
        </td>
      )}
      {visibleColumns.includes("status") && (
        <td className="px-3 py-3">
          <Badge tone={transactionTone(status)}>{status}</Badge>
        </td>
      )}
      {visibleColumns.includes("amount") && (
        <td className="px-3 py-3">
          <FormattedAmountDisplay
            fallbackContractId={activity.attempt.assetCode}
            formattedAmount={formattedAmount}
            showAtomic={false}
          />
          <span className="block break-all text-xs text-slate-500">{activity.attempt.network}</span>
        </td>
      )}
      {visibleColumns.includes("created") && (
        <td className="px-3 py-3 text-slate-700">
          {new Intl.DateTimeFormat("en", {
            dateStyle: "medium",
            timeStyle: "short"
          }).format(new Date(activity.attempt.createdAt))}
        </td>
      )}
      {visibleColumns.includes("failure") && (
        <td className="px-3 py-3">
          {activity.attempt.failureCode ? (
            <div className="max-w-xs">
              <Badge tone="danger">{activity.attempt.failureCode}</Badge>
              <p className="mt-1 text-xs leading-5 text-slate-600">
                {activity.attempt.failureReason}
              </p>
            </div>
          ) : (
            <span className="text-slate-500">None</span>
          )}
        </td>
      )}
      {visibleColumns.includes("evidence") && (
        <td className="px-3 py-3">
          <div className="flex flex-wrap gap-2">
            {activity.receipt ? (
              <Link
                className="inline-flex min-h-9 items-center gap-2 rounded-md border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-50"
                href={`/transactions?receipt=${activity.receipt.id}`}
              >
                <ReceiptText aria-hidden="true" className="h-4 w-4" />
                {activity.receipt.id}
              </Link>
            ) : null}
            {transactionHash ? (
              isSyntheticTransactionId(transactionHash) ? (
                <div className="inline-flex min-h-9 items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 text-amber-700">
                  <span className="text-xs font-medium">Simulation</span>
                  <span className="text-sm font-mono">{shortHash(transactionHash)}</span>
                </div>
              ) : isValidTransactionHash(transactionHash) ? (
                <a
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border border-slate-300 bg-white px-2 text-slate-700 hover:bg-slate-50"
                  href={explorerTransactionUrl(activity.attempt.network, transactionHash) || ""}
                  rel="noreferrer"
                  target="_blank"
                >
                  <ExternalLink aria-hidden="true" className="h-4 w-4" />
                  {shortHash(transactionHash)}
                </a>
              ) : (
                <div className="inline-flex min-h-9 items-center gap-2 rounded-md border border-red-300 bg-red-50 px-2 text-red-700">
                  <span className="text-xs font-medium">Invalid</span>
                  <span className="text-sm font-mono">{shortHash(transactionHash)}</span>
                </div>
              )
            ) : (
              <span className="text-slate-500">Pending</span>
            )}
          </div>
        </td>
      )}
    </tr>
  );
}

function transactionTone(status: PaymentActivityStatus) {
  if (status === "settled") {
    return "success";
  }

  if (status === "failed") {
    return "danger";
  }

  if (status === "verified" || status === "pending") {
    return "warning";
  }

  return "neutral";
}
