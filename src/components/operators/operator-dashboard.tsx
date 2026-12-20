"use client";

import {
  Activity,
  CheckCircle2,
  Database,
  ExternalLink,
  Gauge,
  Network,
  RefreshCcw,
  type LucideIcon
} from "lucide-react";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { useOperatorSnapshot } from "@/components/operators/use-operator-snapshot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataFreshnessBadge } from "@/components/ui/data-freshness-badge";
import { ErrorState } from "@/components/ui/surfaces";
import { loadRuntimeConfig } from "@/config/runtime";
import { docsOrigin, docsRoutes } from "@/services/docs-links";
import {
  buildFacilitatorCapabilityMatrix,
  buildFacilitatorSearch,
  facilitatorsFromOperatorSnapshot,
  parseFacilitatorSelection,
  statusTone,
  type CapabilityMatrixCell,
  type OperatorSnapshot
} from "@/services/operators";
import { normalizeUiError } from "@/services/ui-state";

export function OperatorDashboard() {
  const { error, loading, refetch, snapshot } = useOperatorSnapshot();

  if (loading) {
    return <div className="p-6 text-sm text-slate-600">Loading operator status</div>;
  }

  if (snapshot === null || snapshot === undefined) {
    const state = normalizeUiError(error, {
      code: "BACKEND_UNAVAILABLE",
      description: "Operator state could not be verified against the configured backend.",
      title: "Operator state unavailable"
    });
    return <ErrorState {...state} onRetry={() => void refetch()} />;
  }

  const apiStatus = snapshot.healthRows.find((row) => row.name === "API");
  const rpcStatus = snapshot.healthRows.find((row) => row.name === "RPC");
  const horizonStatus = snapshot.healthRows.find((row) => row.name === "Horizon");
  const settlementQueueDepth = snapshot.metrics.queueDepth["settlement-confirmation"] ?? null;
  const config = loadRuntimeConfig();

  return (
    <>
      <PageHeader
        actions={
          <Button onClick={() => refetch()} type="button" variant="secondary">
            <RefreshCcw aria-hidden="true" className="h-4 w-4" />
            Refresh
          </Button>
        }
        description="Monitor facilitator status, supported Stellar networks, configured assets, settlement queues, and external dependencies."
        title="Operator dashboard"
      />

      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            tone={
              snapshot.source === "api"
                ? "success"
                : snapshot.source === "unavailable"
                  ? "danger"
                  : "warning"
            }
          >
            {sourceLabel(snapshot.source)}
          </Badge>
          <DataFreshnessBadge observedAt={snapshot.checkedAt} source={snapshot.source} />
          {snapshot.warnings.map((warning) => (
            <Badge key={warning} tone="neutral">
              {warning} unavailable
            </Badge>
          ))}
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <StatusMetric
            icon={Activity}
            label="API"
            status={apiStatus?.status ?? "unknown"}
            value={apiStatus?.status ?? "unknown"}
          />
          <StatusMetric
            icon={Database}
            label="Queue depth"
            status={
              settlementQueueDepth === null
                ? "unknown"
                : settlementQueueDepth > 5
                  ? "degraded"
                  : "operational"
            }
            value={String(settlementQueueDepth ?? "unknown")}
          />
          <StatusMetric
            icon={Gauge}
            label="Settlement p95"
            status={
              snapshot.metrics.settlementLatencyP95Ms === null
                ? "unknown"
                : snapshot.metrics.settlementLatencyP95Ms > 1_500
                  ? "degraded"
                  : "operational"
            }
            value={
              snapshot.metrics.settlementLatencyP95Ms === null
                ? "unknown"
                : `${snapshot.metrics.settlementLatencyP95Ms}ms`
            }
          />
          <StatusMetric
            icon={CheckCircle2}
            label="Success rate"
            status={
              snapshot.metrics.settlementSuccessRate === null
                ? "unknown"
                : snapshot.metrics.settlementSuccessRate < 0.9
                  ? "degraded"
                  : "operational"
            }
            value={
              snapshot.metrics.settlementSuccessRate === null
                ? "unknown"
                : `${Math.round(snapshot.metrics.settlementSuccessRate * 100)}%`
            }
          />
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-slate-950">Supported networks</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Assets and schemes advertised by `/v1/supported`.
                </p>
              </div>
              <Network aria-hidden="true" className="h-5 w-5 text-blue-700" />
            </CardHeader>
            <CardBody className="space-y-4">
              {snapshot.supported.kinds.length === 0 ? (
                <p className="text-sm text-slate-600">
                  No supported networks or schemes were reported. Missing data is not treated as
                  unsupported.
                </p>
              ) : null}
              {snapshot.supported.kinds.map((kind) => (
                <div
                  key={`${kind.network}-${kind.scheme}`}
                  className="rounded-md border border-slate-200 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium text-slate-950">{kind.network}</p>
                      <p className="mt-1 text-sm text-slate-600">{kind.scheme} payments</p>
                    </div>
                    <Badge tone={kind.scheme === "exact" ? "success" : "warning"}>
                      {kind.scheme}
                    </Badge>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(kind.extra?.assets ?? []).map((asset) => (
                      <Badge key={`${kind.network}-${kind.scheme}-${asset.code}`} tone="info">
                        {asset.code} / {asset.decimals} decimals
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
              {snapshot.supported.kinds.length === 0 ? (
                <p className="text-sm text-slate-600">Supported schemes are unavailable.</p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <h2 className="text-lg font-semibold text-slate-950">Dependency health</h2>
              <p className="mt-1 text-sm text-slate-600">
                RPC, Horizon, worker, database, Redis, and search status.
              </p>
            </CardHeader>
            <CardBody className="space-y-3">
              {[apiStatus, rpcStatus, horizonStatus]
                .filter((row): row is NonNullable<typeof row> => row !== undefined)
                .map((row) => (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 px-3 py-2"
                    key={row.name}
                  >
                    <div>
                      <p className="font-medium text-slate-950">{row.name}</p>
                      <p className="mt-1 text-xs text-slate-600">{row.detail}</p>
                    </div>
                    <Badge tone={statusTone(row.status)}>{row.status}</Badge>
                  </div>
                ))}
              <Link
                className="inline-flex min-h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                href="/operators/health"
              >
                Full health table
              </Link>
            </CardBody>
          </Card>
        </div>

        {snapshot.capabilities ? (
          <Card>
            <CardHeader>
              <h2 className="text-lg font-semibold text-slate-950">
                Operator & Backend Capabilities
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Source Freshness: {snapshot.capabilities.sourceFreshness ?? "Unknown"} · Checked At:{" "}
                {snapshot.capabilities.checkedAt ?? snapshot.checkedAt}
              </p>
            </CardHeader>
            <CardBody className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {[
                { items: snapshot.capabilities.payment, title: "Payment Capabilities" },
                { items: snapshot.capabilities.catalog, title: "Catalog Capabilities" },
                { items: snapshot.capabilities.mcp, title: "MCP Capabilities" },
                { items: snapshot.capabilities.operator, title: "Operator Capabilities" }
              ].map((group) => (
                <div key={group.title} className="rounded-md border border-slate-200 p-3">
                  <h3 className="font-semibold text-sm text-slate-950">{group.title}</h3>
                  <ul className="mt-2 space-y-1 text-sm">
                    {(group.items ?? []).map((cap, index) => (
                      <li
                        className="flex flex-wrap items-center justify-between gap-2"
                        key={`${cap.name}-${index}`}
                      >
                        <span>
                          {cap.name} {cap.version ? `(v${cap.version})` : ""}
                        </span>
                        <Badge tone={cap.enabled ? "success" : "neutral"}>
                          {cap.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                      </li>
                    ))}
                    {(group.items ?? []).length === 0 ? (
                      <li className="text-xs text-slate-500">No capabilities reported</li>
                    ) : null}
                  </ul>
                </div>
              ))}
            </CardBody>
          </Card>
        ) : null}

        <FacilitatorCapabilityMatrix snapshot={snapshot} />

        <Card>
          <CardHeader>
            <h2 className="text-lg font-semibold text-slate-950">Release evidence</h2>
            <p className="mt-1 text-sm text-slate-600">
              Backend identity and reviewer-verifiable source artifacts.
            </p>
          </CardHeader>
          <CardBody className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge tone={snapshot.version === null ? "warning" : "info"}>
                API {snapshot.version?.version ?? "unknown"}
              </Badge>
              <Badge tone="neutral">Commit {snapshot.version?.commit ?? "unknown"}</Badge>
              <Badge tone="neutral">Conformance {snapshot.conformance?.id ?? "unavailable"}</Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              <EvidenceLink href={config.apiBaseUrl} label="Backend" />
              <EvidenceLink href={`${config.apiBaseUrl}/openapi.json`} label="OpenAPI" />
              <EvidenceLink
                href="https://github.com/LumenRoute/lumenbazaar-backend"
                label="Backend source"
              />
              <EvidenceLink
                href="https://github.com/LumenRoute/lumenbazaar-contracts"
                label="Contracts"
              />
              <EvidenceLink href={`${docsOrigin}${docsRoutes.operator}`} label="Documentation" />
              {snapshot.version?.commit !== undefined ? (
                <EvidenceLink
                  href={`https://github.com/LumenRoute/lumenbazaar-backend/commit/${snapshot.version.commit}`}
                  label="Release commit"
                />
              ) : null}
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function StatusMetric({
  icon: Icon,
  label,
  status,
  value
}: {
  icon: LucideIcon;
  label: string;
  status: "operational" | "degraded" | "down" | "unknown";
  value: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-slate-600">{label}</h2>
        <Icon aria-hidden="true" className="h-5 w-5 text-teal-700" />
      </CardHeader>
      <CardBody>
        <p className="break-words text-2xl font-semibold capitalize text-slate-950">{value}</p>
        <Badge className="mt-3" tone={statusTone(status)}>
          {status}
        </Badge>
      </CardBody>
    </Card>
  );
}

function EvidenceLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      className="inline-flex min-h-10 items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      <ExternalLink aria-hidden="true" className="h-4 w-4" />
      {label}
    </a>
  );
}

function sourceLabel(source: "api" | "demo" | "partial" | "unavailable") {
  if (source === "api") return "Live API data";
  if (source === "demo") return "Explicit demo data";
  if (source === "partial") return "Partial API data";
  return "API unavailable";
}

function FacilitatorCapabilityMatrix({ snapshot }: { snapshot: OperatorSnapshot }) {
  const config = loadRuntimeConfig();
  const facilitators = useMemo(
    () => facilitatorsFromOperatorSnapshot(snapshot, config.apiBaseUrl),
    [config.apiBaseUrl, snapshot]
  );
  const availableIds = useMemo(
    () => facilitators.map((facilitator) => facilitator.id),
    [facilitators]
  );
  const search = useSyncExternalStore(
    subscribeToLocation,
    () => window.location.search,
    () => ""
  );
  const selected = parseFacilitatorSelection(search, availableIds);
  const visible = facilitators.filter((facilitator) => selected.includes(facilitator.id));
  const rows = buildFacilitatorCapabilityMatrix(visible);

  function toggleFacilitator(id: string) {
    const next = selected.includes(id)
      ? selected.length === 1
        ? selected
        : selected.filter((entry) => entry !== id)
      : [...selected, id];
    if (typeof window !== "undefined") {
      const nextSearch = buildFacilitatorSearch(window.location.search, next, availableIds);
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${nextSearch}${window.location.hash}`
      );
      window.dispatchEvent(new Event("lumenbazaar:locationchange"));
    }
  }

  return (
    <Card>
      <CardHeader>
        <h2 className="text-lg font-semibold text-slate-950">Facilitator capability matrix</h2>
        <p className="mt-1 text-sm text-slate-600">
          Compare networks, assets, settlement, finality, and limits. Missing capability data stays
          marked unavailable rather than unsupported.
        </p>
      </CardHeader>
      <CardBody className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-slate-700">
            Facilitators in this comparison
          </legend>
          <div className="flex flex-wrap gap-3">
            {facilitators.map((facilitator) => (
              <label
                className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-700"
                key={facilitator.id}
              >
                <input
                  aria-label={`Compare ${facilitator.name}`}
                  checked={selected.includes(facilitator.id)}
                  className="h-4 w-4 rounded border-slate-300"
                  disabled={selected.length === 1 && selected.includes(facilitator.id)}
                  onChange={() => toggleFacilitator(facilitator.id)}
                  type="checkbox"
                />
                <span>{facilitator.name}</span>
                {facilitator.stale ? <Badge tone="warning">stale</Badge> : null}
                {!facilitator.available ? <Badge tone="neutral">unavailable</Badge> : null}
              </label>
            ))}
          </div>
        </fieldset>

        {visible.length === 0 ? (
          <p className="text-sm text-slate-600">Select at least one facilitator to compare.</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-slate-600">
            No capability claims are available for the selected facilitators.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Capability</th>
                  {visible.map((facilitator) => (
                    <th className="px-3 py-2 font-medium" key={facilitator.id}>
                      {facilitator.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rows.map((row) => (
                  <tr key={row.id} className="align-top">
                    <th className="px-3 py-3 font-medium text-slate-950">
                      <span className="block text-xs uppercase text-slate-500">{row.category}</span>
                      <span className="break-all">{row.label}</span>
                    </th>
                    {visible.map((facilitator) => (
                      <td className="px-3 py-3" key={facilitator.id}>
                        <MatrixCell cell={row.cells[facilitator.id]} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function MatrixCell({ cell }: { cell: CapabilityMatrixCell | undefined }) {
  if (cell === undefined) {
    return <Badge tone="neutral">Unavailable</Badge>;
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1">
        <Badge
          tone={
            cell.status === "supported"
              ? "success"
              : cell.status === "unsupported"
                ? "danger"
                : "neutral"
          }
        >
          {cell.status === "supported"
            ? "Supported"
            : cell.status === "unsupported"
              ? "Unsupported"
              : "Unavailable"}
        </Badge>
        {cell.stale ? <Badge tone="warning">stale</Badge> : null}
      </div>
      {cell.value !== null && cell.status === "supported" && cell.value !== "Supported" ? (
        <p className="break-all text-xs text-slate-700">{cell.value}</p>
      ) : null}
      <p className="break-all text-xs text-slate-500">
        {cell.source} · {cell.observedAt ?? "observation time unavailable"}
      </p>
    </div>
  );
}

function subscribeToLocation(onStoreChange: () => void) {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("popstate", onStoreChange);
  window.addEventListener("lumenbazaar:locationchange", onStoreChange);
  return () => {
    window.removeEventListener("popstate", onStoreChange);
    window.removeEventListener("lumenbazaar:locationchange", onStoreChange);
  };
}
