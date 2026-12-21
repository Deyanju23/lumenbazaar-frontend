import { apiClient, type LumenBazaarApiClient } from "@/services/api/client";
import type {
  CapabilityDocument,
  ConformanceRun,
  Health,
  NetworksResponse,
  Readiness,
  SupportedPaymentSchemes,
  Version
} from "@/services/api/schemas";
import { isDemoMode, type RuntimeEnvironment } from "@/config/runtime";
import {
  demoConformanceRun,
  demoHealthRows,
  demoOperatorMetrics,
  demoSupportedPaymentSchemes
} from "@/fixtures/lumenbazaar";
import { currentRuntimeMode } from "@/services/runtime-mode";

export type OperatorHealthStatus = "operational" | "degraded" | "down" | "unknown";

export type NetworkProbeStatus = "operational" | "degraded" | "unavailable" | "unknown";

export type NetworkProbeCheck = {
  checkedAt: string | null;
  detail: string;
  status: NetworkProbeStatus;
};

export type NetworkStatusProbe = {
  backend: NetworkProbeCheck;
  checkedAt: string;
  stellar: NetworkProbeCheck;
};

export type NetworkStatusLevel =
  | "operational"
  | "offline"
  | "degraded"
  | "unverifiable"
  | "checking";

export type NetworkStatusAssessment = {
  backend: NetworkProbeCheck;
  browser: {
    observedAt: string;
    status: "online" | "offline";
  };
  level: NetworkStatusLevel;
  stellar: NetworkProbeCheck;
};

export type OperatorHealthRow = {
  checkedAt: string;
  detail: string;
  name: "API" | "Worker" | "Search" | "Redis" | "Postgres" | "RPC" | "Horizon";
  status: OperatorHealthStatus;
};

export type DependencyLatencyName = "API" | "Database" | "Redis" | "Horizon" | "RPC" | "Worker";

export type DependencyLatencyState = "healthy" | "warning" | "critical" | "unavailable";

export type DependencyLatencyRow = {
  availability: "available" | "unavailable";
  detail: string;
  latencyMs: number | null;
  name: DependencyLatencyName;
  observedAt: string | null;
  state: DependencyLatencyState;
  thresholdMs: number;
};

export const DEPENDENCY_LATENCY_THRESHOLDS_MS: Record<DependencyLatencyName, number> = {
  API: 500,
  Database: 150,
  Horizon: 1000,
  RPC: 1000,
  Redis: 50,
  Worker: 2000
};

export type OperatorSnapshot = {
  capabilities?: CapabilityDocument | null;
  checkedAt: string;
  conformance: ConformanceRun | null;
  healthRows: OperatorHealthRow[];
  latencyRows?: DependencyLatencyRow[];
  metrics: {
    queueDepth: Record<string, number | null>;
    settlementLatencyP95Ms: number | null;
    settlementSuccessRate: number | null;
  };
  networks: NetworksResponse["networks"];
  source: "api" | "demo" | "partial" | "unavailable";
  supported: SupportedPaymentSchemes;
  version: Version | null;
  warnings: string[];
};

type OperatorClient = Pick<
  LumenBazaarApiClient,
  | "getHealth"
  | "getLatestConformanceRun"
  | "getNetworks"
  | "getReadiness"
  | "getSupported"
  | "getVersion"
> & { getCapabilities?: LumenBazaarApiClient["getCapabilities"] };

type NetworkProbeClient = Pick<LumenBazaarApiClient, "getHealth" | "getReadiness">;

export async function loadOperatorSnapshot(
  client: OperatorClient = apiClient,
  mode: RuntimeEnvironment = currentRuntimeMode()
): Promise<OperatorSnapshot> {
  if (isDemoMode(mode)) {
    const checkedAt = new Date().toISOString();
    return {
      checkedAt,
      capabilities: {
        catalog: [{ name: "demo-catalog", enabled: true, version: "1.0.0" }],
        mcp: [{ name: "demo-mcp", enabled: true, version: "1.0.0" }],
        operator: [{ name: "demo-operator", enabled: true, version: "1.0.0" }],
        payment: [{ name: "demo-payment", enabled: true, version: "1.0.0" }],
        checkedAt,
        sourceFreshness: "realtime"
      },
      conformance: demoConformanceRun,
      healthRows: demoOperatorHealthRows(),
      metrics: demoOperatorMetrics,
      networks: demoNetworks(),
      source: "demo",
      supported: demoSupportedPaymentSchemes,
      version: {
        commit: "demo-build",
        environment: "demo",
        service: "lumenbazaar-backend",
        version: "0.1.0"
      },
      warnings: []
    };
  }
  if (latencyMs <= thresholdMs) return "healthy";
  if (latencyMs <= thresholdMs * 2) return "warning";
  return "critical";
}

  const checkedAt = new Date().toISOString();
  const [health, readiness, networksResponse, supported, conformance, version, capabilities] =
    await Promise.allSettled([
      client.getHealth(),
      client.getReadiness(),
      client.getNetworks(),
      client.getSupported(),
      client.getLatestConformanceRun(),
      client.getVersion(),
      client.getCapabilities?.() ?? Promise.resolve(null)
    ]);
  const networks = networksResponse.status === "fulfilled" ? networksResponse.value.networks : [];
  const results = {
    health,
    readiness,
    networks: networksResponse,
    supported,
    conformance,
    version
  };
  const unavailable = Object.entries(results)
    .filter(([, result]) => result.status === "rejected")
    .map(([name]) => name);
  const successful = Object.keys(results).length - unavailable.length;

  return {
    checkedAt,
    capabilities:
      capabilities.status === "fulfilled" && capabilities.value !== null
        ? capabilities.value
        : null,
    conformance: conformance.status === "fulfilled" ? conformance.value : null,
    healthRows: liveHealthRows(
      health.status === "fulfilled" ? health.value : undefined,
      readiness.status === "fulfilled" ? readiness.value : undefined,
      { networks },
      checkedAt
    ),
    metrics: {
      queueDepth: { "settlement-confirmation": null },
      settlementLatencyP95Ms: null,
      settlementSuccessRate: null
    },
    networks,
    source: successful === 0 ? "unavailable" : unavailable.length === 0 ? "api" : "partial",
    supported:
      supported.status === "fulfilled"
        ? supported.value
        : { extensions: [], kinds: [], signers: {} },
    version: version.status === "fulfilled" ? version.value : null,
    warnings: [...unavailable, "metrics"]
  };
}

/**
 * Read-only connectivity probe for the global status banner.
 *
 * It intentionally performs GET requests only. Recovery uses this probe and
 * never replays payment verification, settlement, or any other mutation.
 */
export async function probeNetworkStatus(
  client: NetworkProbeClient = apiClient,
  mode: RuntimeEnvironment = currentRuntimeMode()
): Promise<NetworkStatusProbe> {
  const checkedAt = new Date().toISOString();

  if (isDemoMode(mode)) {
    return {
      backend: {
        checkedAt,
        detail: "Explicit demo mode; backend readiness is bundled, not probed.",
        status: "operational"
      },
      checkedAt,
      stellar: {
        checkedAt,
        detail: "Explicit demo mode; Stellar readiness is bundled, not probed.",
        status: "operational"
      }
    };
  }

  const [health, readiness] = await Promise.allSettled([client.getHealth(), client.getReadiness()]);

  let backend: NetworkProbeCheck;
  if (health.status === "fulfilled" && health.value.ok) {
    backend = {
      checkedAt,
      detail: `${health.value.service} responded for ${health.value.app}.`,
      status: "operational"
    };
  } else if (health.status === "fulfilled") {
    backend = {
      checkedAt,
      detail: "The backend health check reported an unhealthy service.",
      status: "unavailable"
    };
  } else if (readiness.status === "fulfilled") {
    backend = {
      checkedAt,
      detail: "Health is unavailable, but backend readiness responded.",
      status: "degraded"
    };
  } else {
    backend = {
      checkedAt,
      detail: "The backend health and readiness checks could not be reached.",
      status: "unavailable"
    };
  }

  if (readiness.status === "fulfilled" && !readiness.value.ok && backend.status === "operational") {
    backend = {
      checkedAt,
      detail: "The backend reported that it is not ready to serve payments.",
      status: "degraded"
    };
  }

  let stellar: NetworkProbeCheck;
  if (readiness.status === "rejected") {
    stellar = {
      checkedAt: null,
      detail: "Stellar RPC and Horizon readiness could not be verified.",
      status: "unknown"
    };
  } else {
    const rpc = readiness.value.checks.stellarRpc;
    const horizon = readiness.value.checks.horizon;
    const statuses = [stellarProbeStatus(rpc.status), stellarProbeStatus(horizon.status)];
    const status = statuses.includes("unavailable")
      ? "unavailable"
      : statuses.includes("degraded")
        ? "degraded"
        : "operational";

    stellar = {
      checkedAt,
      detail: `RPC ${probeStatusLabel(rpc.status)}${
        rpc.detail === undefined ? "" : ` (${rpc.detail})`
      }; Horizon ${probeStatusLabel(horizon.status)}${
        horizon.detail === undefined ? "" : ` (${horizon.detail})`
      }.`,
      status
    };
  }

  return { backend, checkedAt, stellar };
}

/**
 * Combines the browser connectivity state with the last read-only probe. The
 * browser source is authoritative for offline state; backend and Stellar
 * checks are never treated as evidence that the browser has a connection.
 */
export function assessNetworkStatus({
  browserObservedAt,
  online,
  probe
}: {
  browserObservedAt: string;
  online: boolean;
  probe: NetworkStatusProbe | undefined;
}): NetworkStatusAssessment {
  const backend: NetworkProbeCheck = online
    ? (probe?.backend ?? {
        checkedAt: null,
        detail: "Backend status checks have not completed yet.",
        status: "unknown"
      })
    : {
        checkedAt: probe?.backend.checkedAt ?? null,
        detail: "Backend checks pause while the browser is offline.",
        status: "unknown"
      };
  const stellar: NetworkProbeCheck = online
    ? (probe?.stellar ?? {
        checkedAt: null,
        detail: "Stellar status checks have not completed yet.",
        status: "unknown"
      })
    : {
        checkedAt: probe?.stellar.checkedAt ?? null,
        detail: "Stellar checks pause while the browser is offline.",
        status: "unknown"
      };

  let level: NetworkStatusLevel;
  if (!online) {
    level = "offline";
  } else if (probe === undefined) {
    level = "checking";
  } else if (
    [backend.status, stellar.status].some(
      (status) => status === "degraded" || status === "unavailable"
    )
  ) {
    level = "degraded";
  } else if ([backend.status, stellar.status].some((status) => status === "unknown")) {
    level = "unverifiable";
  } else {
    level = "operational";
  }

  return {
    backend,
    browser: { observedAt: browserObservedAt, status: online ? "online" : "offline" },
    level,
    stellar
  };
}

/**
 * Stable announcement key. Timestamps are deliberately excluded so repeated
 * polls of the same state do not re-announce to screen readers.
 */
export function networkAnnouncementKey(assessment: NetworkStatusAssessment) {
  if (assessment.level === "checking") return "";
  if (assessment.level === "offline") return "offline";
  return `${assessment.level}:${assessment.backend.status}:${assessment.stellar.status}`;
}

/**
 * Returns the next announcement only when the state changed. The first healthy
 * check stays silent, and recovery is announced only after a prior notice.
 */
export function nextNetworkAnnouncement(
  previousKey: string | null,
  assessment: NetworkStatusAssessment
): { key: string; message: string } | null {
  const key = networkAnnouncementKey(assessment);

  if (key === "" || key === previousKey) return null;
  if (assessment.level === "operational" && previousKey === null) return null;

  const message = networkAnnouncementMessage(assessment);
  return message === "" ? null : { key, message };
}

export function networkAnnouncementMessage(assessment: NetworkStatusAssessment) {
  if (assessment.level === "offline") {
    return "Offline. Browser network access is unavailable; payment and settlement actions need a connection.";
  }

  if (assessment.level === "degraded") {
    return `Degraded service checks. Backend: ${assessment.backend.detail} Stellar: ${assessment.stellar.detail}`;
  }

  if (assessment.level === "unverifiable") {
    return "Service checks could not be verified. Treat payment capabilities as unavailable.";
  }

  if (assessment.level === "operational") {
    return "Connection restored. Backend and Stellar checks are operational.";
  }

  return "";
}

export function conformanceEndpointStatus(
  run: ConformanceRun,
  endpoint: ConformanceRun["results"][number]["endpoint"]
) {
  const results = run.results.filter((result) => result.endpoint === endpoint);

  if (results.some((result) => result.status === "failed")) {
    return "failed";
  }

  if (results.some((result) => result.status === "passed")) {
    return "passed";
  }

  if (results.some((result) => result.status === "reserved")) {
    return "reserved";
  }

  return "missing";
}

export function statusTone(status: OperatorHealthStatus | ConformanceRun["status"] | "reserved") {
  if (status === "operational" || status === "passed") {
    return "success";
  }

  if (status === "degraded" || status === "reserved") {
    return "warning";
  }

  if (status === "unknown") return "neutral";

  return "danger";
}

function liveHealthRows(
  health: Health | undefined,
  readiness: Readiness | undefined,
  networks: NetworksResponse,
  checkedAt: string
): OperatorHealthRow[] {
  const apiStatus: OperatorHealthStatus =
    health === undefined ? "unknown" : health.ok ? "operational" : "down";
  const configuredNetworks = networks.networks.length;

  return [
    {
      checkedAt,
      detail:
        health === undefined
          ? "API health could not be verified."
          : `${health.service} responded for ${health.app}.`,
      name: "API",
      status: apiStatus
    },
    {
      checkedAt,
      detail: "Worker queue telemetry is unavailable through the JSON API.",
      name: "Worker",
      status: "unknown"
    },
    {
      checkedAt,
      detail:
        readiness === undefined
          ? "Search readiness could not be verified."
          : "Search follows backend readiness.",
      name: "Search",
      status: readiness === undefined ? "unknown" : readiness.ok ? "operational" : "down"
    },
    {
      checkedAt,
      detail: readiness?.checks.redis.detail ?? "Redis readiness is unavailable.",
      name: "Redis",
      status: readiness === undefined ? "unknown" : readinessStatus(readiness.checks.redis.status)
    },
    {
      checkedAt,
      detail: readiness?.checks.database.detail ?? "Database readiness is unavailable.",
      name: "Postgres",
      status:
        readiness === undefined ? "unknown" : readinessStatus(readiness.checks.database.status)
    },
    {
      checkedAt,
      detail:
        readiness?.checks.stellarRpc.detail ??
        `${configuredNetworks} configured Stellar RPC endpoint(s).`,
      name: "RPC",
      status:
        readiness === undefined ? "unknown" : readinessStatus(readiness.checks.stellarRpc.status)
    },
    {
      checkedAt,
      detail:
        readiness?.checks.horizon.detail ??
        `${configuredNetworks} configured Stellar Horizon endpoint(s).`,
      name: "Horizon",
      status: readiness === undefined ? "unknown" : readinessStatus(readiness.checks.horizon.status)
    }
  ];
}

function readinessStatus(
  status: Readiness["checks"][keyof Readiness["checks"]]["status"]
): OperatorHealthStatus {
  if (status === "ready") return "operational";
  if (status === "not_required") return "degraded";
  return "down";
}

function stellarProbeStatus(
  status: Readiness["checks"]["stellarRpc"]["status"]
): NetworkProbeStatus {
  if (status === "ready") return "operational";
  if (status === "not_required") return "degraded";
  return "unavailable";
}

function probeStatusLabel(status: Readiness["checks"]["stellarRpc"]["status"]) {
  if (status === "ready") return "ready";
  if (status === "not_required") return "not configured";
  return "unavailable";
}

function demoOperatorHealthRows(): OperatorHealthRow[] {
  return demoHealthRows.map((row) => ({
    ...row,
    name: row.name as OperatorHealthRow["name"],
    status: row.status as OperatorHealthStatus
  }));
}

function demoNetworks(): NetworksResponse["networks"] {
  return demoSupportedPaymentSchemes.kinds.map((kind) => ({
    assets: (kind.extra?.assets ?? []).map((asset) => ({
      code: asset.code,
      decimals: asset.decimals,
      issuer: asset.issuer
    })),
    displayName: kind.network === "stellar:testnet" ? "Stellar Testnet" : "Stellar Public Network",
    horizonUrl:
      kind.network === "stellar:testnet"
        ? "https://horizon-testnet.stellar.org"
        : "https://horizon.stellar.org",
    id: kind.network,
    passphrase:
      kind.network === "stellar:testnet"
        ? "Test SDF Network ; September 2015"
        : "Public Global Stellar Network ; September 2015",
    rpcUrl:
      kind.network === "stellar:testnet"
        ? "https://soroban-testnet.stellar.org"
        : "https://mainnet.sorobanrpc.com"
  }));
}

export type FacilitatorCapabilityRecord = {
  assets: string[] | null;
  available: boolean;
  baseUrl?: string;
  extensions: string[] | null;
  finality: string[] | null;
  id: string;
  limits: Record<string, number | string | boolean> | null;
  name: string;
  networks: string[] | null;
  observedAt: string | null;
  settlement: string[] | null;
  source: string;
  stale: boolean;
};

export type FacilitatorCapabilityInput = {
  available?: boolean;
  baseUrl?: string;
  finality?: string[] | null;
  id: string;
  limits?: Record<string, number | string | boolean> | null;
  name: string;
  networks?: NetworksResponse["networks"] | null;
  observedAt?: string | null;
  source?: string;
  supported?: SupportedPaymentSchemes | null;
};

export type CapabilityMatrixCell = {
  observedAt: string | null;
  source: string;
  stale: boolean;
  status: "supported" | "unsupported" | "unavailable";
  value: string | null;
};

export type CapabilityMatrixRow = {
  category: "asset" | "finality" | "limit" | "network" | "settlement";
  cells: Record<string, CapabilityMatrixCell>;
  id: string;
  label: string;
};

export const DEFAULT_CAPABILITY_STALE_AFTER_MS = 5 * 60 * 1000;

export function isCapabilityStale(
  observedAt: string | null | undefined,
  now: number = Date.now(),
  staleAfterMs: number = DEFAULT_CAPABILITY_STALE_AFTER_MS
) {
  if (!observedAt) return true;
  const observed = Date.parse(observedAt);
  if (!Number.isFinite(observed)) return true;
  return now - observed > staleAfterMs;
}

/** Normalizes facilitator responses while preserving source and observation time. */
export function normalizeFacilitatorCapabilities(
  input: FacilitatorCapabilityInput,
  options: { now?: number; staleAfterMs?: number } = {}
): FacilitatorCapabilityRecord {
  const available = input.available !== false;
  const observedAt = input.observedAt ?? null;
  const supported = available ? (input.supported ?? null) : null;
  const networksList = available ? (input.networks ?? null) : null;

  let networks: string[] | null = null;
  const networkValues = new Set<string>();

  if (networksList !== null) {
    for (const network of networksList) networkValues.add(network.id);
    networks = [...networkValues];
  } else if (supported !== null) {
    for (const kind of supported.kinds) networkValues.add(kind.network);
    networks = [...networkValues];
  }

  let assets: string[] | null = null;
  const assetValues = new Set<string>();

  if (supported !== null) {
    for (const kind of supported.kinds) {
      const kindAssets = kind.extra?.assets ?? [];
      for (const asset of kindAssets) {
        assetValues.add(`${kind.network}:${asset.code}:${asset.issuer}`);
      }
    }
    assets = [...assetValues];
  } else if (networksList !== null) {
    for (const network of networksList) {
      for (const asset of network.assets) {
        assetValues.add(`${network.id}:${asset.code}:${asset.issuer}`);
      }
    }
    assets = [...assetValues];
  }

  let settlement: string[] | null = null;
  if (supported !== null) {
    settlement = supported.kinds.map((kind) => `${kind.network}:${kind.scheme}`);
  }

  const extensions = supported !== null ? [...supported.extensions] : null;
  const finality = available && input.finality !== undefined ? input.finality : null;
  const limits = available && input.limits !== undefined ? input.limits : null;

  return {
    assets,
    available,
    baseUrl: input.baseUrl,
    extensions,
    finality,
    id: input.id,
    limits,
    name: input.name,
    networks,
    observedAt,
    settlement,
    source: input.source ?? "configured facilitator",
    stale: isCapabilityStale(observedAt, options.now, options.staleAfterMs)
  };
}

const CATEGORY_ORDER: CapabilityMatrixRow["category"][] = [
  "network",
  "asset",
  "settlement",
  "finality",
  "limit"
];

function valuesForCategory(
  facilitator: FacilitatorCapabilityRecord,
  category: CapabilityMatrixRow["category"]
): string[] {
  switch (category) {
    case "network":
      return facilitator.networks ?? [];
    case "asset":
      return facilitator.assets ?? [];
    case "settlement":
      return facilitator.settlement ?? [];
    case "finality":
      return facilitator.finality ?? [];
    case "limit":
      return facilitator.limits === null ? [] : Object.keys(facilitator.limits).sort();
  }
}

function cellForValue(
  facilitator: FacilitatorCapabilityRecord,
  category: CapabilityMatrixRow["category"],
  value: string
): CapabilityMatrixCell {
  const base = {
    observedAt: facilitator.observedAt,
    source: facilitator.source,
    stale: facilitator.stale
  };

  if (!facilitator.available) {
    return { ...base, status: "unavailable", value: null };
  }

  if (category === "limit") {
    if (facilitator.limits === null || !(value in facilitator.limits)) {
      return { ...base, status: "unavailable", value: null };
    }
    const limit = facilitator.limits[value];
    return {
      ...base,
      status: limit === false ? "unsupported" : "supported",
      value: String(limit)
    };
  }

  const knownValues = (() => {
    switch (category) {
      case "network":
        return facilitator.networks;
      case "asset":
        return facilitator.assets;
      case "settlement":
        return facilitator.settlement;
      case "finality":
        return facilitator.finality;
      default:
        return null;
    }
  })();

  if (knownValues === null) {
    return { ...base, status: "unavailable", value: null };
  }

  return knownValues.includes(value)
    ? { ...base, status: "supported", value: "Supported" }
    : { ...base, status: "unsupported", value: "Unsupported" };
}

/** Compares normalized facilitator claims. Missing data stays unavailable. */
export function buildFacilitatorCapabilityMatrix(
  facilitators: FacilitatorCapabilityRecord[]
): CapabilityMatrixRow[] {
  const rows: CapabilityMatrixRow[] = [];

  for (const category of CATEGORY_ORDER) {
    const values = new Set<string>();
    for (const facilitator of facilitators) {
      for (const value of valuesForCategory(facilitator, category)) values.add(value);
    }

    for (const value of [...values].sort()) {
      const cells: Record<string, CapabilityMatrixCell> = {};
      for (const facilitator of facilitators) {
        cells[facilitator.id] = cellForValue(facilitator, category, value);
      }
      rows.push({
        category,
        cells,
        id: `${category}:${value}`,
        label: value
      });
    }
  }

  return rows;
}

export function parseFacilitatorSelection(search: string, availableIds: string[]): string[] {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const raw = params.get("facilitators");
  if (raw === null || raw.trim() === "") return [...availableIds];

  const requested = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0 && availableIds.includes(entry));

  return requested.length === 0 ? [...availableIds] : [...new Set(requested)];
}

export function buildFacilitatorSearch(
  currentSearch: string,
  selectedIds: string[],
  availableIds: string[]
): string {
  const params = new URLSearchParams(
    currentSearch.startsWith("?") ? currentSearch.slice(1) : currentSearch
  );
  const valid = [...new Set(selectedIds.filter((id) => availableIds.includes(id)))];

  if (valid.length === 0 || valid.length === availableIds.length) {
    params.delete("facilitators");
  } else {
    params.set("facilitators", valid.join(","));
  }

  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

export function demoFacilitatorCapabilities(
  now: number = Date.now()
): FacilitatorCapabilityRecord[] {
  const fresh = new Date(now - 30_000).toISOString();
  const older = new Date(now - 10 * 60 * 1000).toISOString();

  return [
    normalizeFacilitatorCapabilities(
      {
        finality: ["ledger_finality"],
        id: "demo-primary",
        limits: { maxAmount: "10.0000000", maxCalls: 20, timeoutSeconds: 30 },
        name: "Primary demo facilitator",
        networks: demoNetworks(),
        observedAt: fresh,
        source: "synthetic demo facilitator response",
        supported: demoSupportedPaymentSchemes
      },
      { now, staleAfterMs: DEFAULT_CAPABILITY_STALE_AFTER_MS }
    ),
    normalizeFacilitatorCapabilities(
      {
        finality: ["instant_finality"],
        id: "demo-secondary",
        limits: { maxAmount: "5.0000000", maxCalls: 5 },
        name: "Secondary demo facilitator",
        observedAt: older,
        source: "synthetic demo facilitator fixture",
        supported: {
          extensions: ["bazaar", "mcp"],
          kinds: [
            {
              extra: {
                assets: [
                  {
                    code: "USDC",
                    decimals: 7,
                    issuer: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"
                  },
                  {
                    code: "XLM",
                    decimals: 7,
                    issuer: ""
                  }
                ]
              },
              network: "stellar:testnet",
              scheme: "exact",
              x402Version: 2
            },
            {
              extra: { assets: [] },
              network: "stellar:pubnet",
              scheme: "upto",
              x402Version: 2
            }
          ],
          signers: {}
        }
      },
      { now, staleAfterMs: DEFAULT_CAPABILITY_STALE_AFTER_MS }
    )
  ];
}

export function facilitatorsFromOperatorSnapshot(
  snapshot: OperatorSnapshot,
  apiBaseUrl = "configured-backend"
): FacilitatorCapabilityRecord[] {
  if (snapshot.source === "demo") return demoFacilitatorCapabilities();

  return [
    normalizeFacilitatorCapabilities({
      available: snapshot.source !== "unavailable",
      baseUrl: apiBaseUrl,
      id: "configured",
      name: "Configured facilitator",
      networks: snapshot.networks,
      observedAt: snapshot.checkedAt,
      source: snapshot.source === "api" ? "live API response" : `${snapshot.source} API response`,
      supported:
        snapshot.source === "unavailable"
          ? null
          : snapshot.supported.kinds.length > 0 || snapshot.source === "api"
            ? snapshot.supported
            : null
    })
  ];
}
