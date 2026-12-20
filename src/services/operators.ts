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

export async function loadOperatorSnapshot(
  client: OperatorClient = apiClient,
  mode: RuntimeEnvironment = currentRuntimeMode()
): Promise<OperatorSnapshot> {
  if (isDemoMode(mode)) {
    const checkedAt = new Date().toISOString();
    return {
      checkedAt,
      capabilities: {
        catalog: [{ enabled: true, name: "demo-catalog", version: "1.0.0" }],
        checkedAt,
        mcp: [{ enabled: true, name: "demo-mcp", version: "1.0.0" }],
        operator: [{ enabled: true, name: "demo-operator", version: "1.0.0" }],
        payment: [{ enabled: true, name: "demo-payment", version: "1.0.0" }],
        sourceFreshness: "realtime"
      },
      conformance: demoConformanceRun,
      healthRows: demoOperatorHealthRows(),
      latencyRows: normalizeDependencyLatencies({
        checkedAt,
        demo: true
      }),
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

  const checkedAt = new Date().toISOString();
  const capabilitiesPromise = client.getCapabilities
    ? client.getCapabilities()
    : Promise.resolve(null);
  const [health, readiness, networksResponse, supported, conformance, version, capabilities] =
    await Promise.allSettled([
      client.getHealth(),
      client.getReadiness(),
      client.getNetworks(),
      client.getSupported(),
      client.getLatestConformanceRun(),
      client.getVersion(),
      capabilitiesPromise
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
  const healthValue = health.status === "fulfilled" ? health.value : undefined;
  const readinessValue = readiness.status === "fulfilled" ? readiness.value : undefined;

  return {
    checkedAt,
    capabilities: capabilities.status === "fulfilled" ? capabilities.value : null,
    conformance: conformance.status === "fulfilled" ? conformance.value : null,
    healthRows: liveHealthRows(healthValue, readinessValue, { networks }, checkedAt),
    latencyRows: normalizeDependencyLatencies({
      checkedAt,
      health: healthValue,
      readiness: readinessValue
    }),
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
    warnings:
      capabilities.status === "rejected"
        ? [...unavailable, "capabilities", "metrics"]
        : [...unavailable, "metrics"]
  };
}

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
> &
  Partial<Pick<LumenBazaarApiClient, "getCapabilities">>;

type NetworkProbeClient = Pick<LumenBazaarApiClient, "getHealth" | "getReadiness">;

export function classifyDependencyLatency(
  latencyMs: number | null | undefined,
  thresholdMs: number
): DependencyLatencyState {
  if (typeof latencyMs !== "number" || !Number.isFinite(latencyMs) || latencyMs < 0) {
    return "unavailable";
  }
  if (latencyMs <= thresholdMs) return "healthy";
  if (latencyMs <= thresholdMs * 2) return "warning";
  return "critical";
}

function latencyRow(
  name: DependencyLatencyName,
  latencyMs: number | null | undefined,
  observedAt: string | null,
  unavailableDetail: string
): DependencyLatencyRow {
  const thresholdMs = DEPENDENCY_LATENCY_THRESHOLDS_MS[name];
  const available = typeof latencyMs === "number" && Number.isFinite(latencyMs) && latencyMs >= 0;
  const value: number | null = available ? (latencyMs as number) : null;

  return {
    availability: available ? "available" : "unavailable",
    detail:
      value !== null
        ? `Measured ${latencyLabel(value)} against a ${thresholdMs} ms threshold.`
        : unavailableDetail,
    latencyMs: value,
    name,
    observedAt: available ? observedAt : null,
    state: classifyDependencyLatency(value, thresholdMs),
    thresholdMs
  };
}

function latencyLabel(value: number) {
  return value === 0 ? "0 ms (zero latency)" : `${Math.round(value)} ms`;
}

/**
 * Normalizes dependency latency measurements from operator health and
 * readiness responses. Missing measurements stay explicitly unavailable and
 * are never confused with a healthy 0 ms reading.
 */
export function normalizeDependencyLatencies(input: {
  checkedAt: string;
  demo?: boolean;
  health?: Health;
  readiness?: Readiness;
  workerLatencyMs?: number | null;
}): DependencyLatencyRow[] {
  const { checkedAt, health, readiness } = input;
  const observedAt = checkedAt;

  if (input.demo) {
    return [
      latencyRow("API", 42, observedAt, "API latency measurement is unavailable."),
      latencyRow("Database", 8, observedAt, "Database latency measurement is unavailable."),
      latencyRow("Redis", 0, observedAt, "Redis latency measurement is unavailable."),
      latencyRow("Horizon", 180, observedAt, "Horizon latency measurement is unavailable."),
      latencyRow("RPC", 120, observedAt, "RPC latency measurement is unavailable."),
      latencyRow("Worker", 300, observedAt, "Worker latency measurement is unavailable.")
    ];
  }

  const readinessObservedAt = readiness === undefined ? null : observedAt;

  return [
    latencyRow(
      "API",
      health?.latencyMs,
      health === undefined ? null : observedAt,
      health === undefined
        ? "API health could not be verified."
        : "API latency measurement is unavailable."
    ),
    latencyRow(
      "Database",
      readiness?.checks.database.latencyMs,
      readinessObservedAt,
      readiness === undefined
        ? "Database readiness is unavailable."
        : "Database latency measurement is unavailable."
    ),
    latencyRow(
      "Redis",
      readiness?.checks.redis.latencyMs,
      readinessObservedAt,
      readiness === undefined
        ? "Redis readiness is unavailable."
        : "Redis latency measurement is unavailable."
    ),
    latencyRow(
      "Horizon",
      readiness?.checks.horizon.latencyMs,
      readinessObservedAt,
      readiness === undefined
        ? "Horizon readiness is unavailable."
        : "Horizon latency measurement is unavailable."
    ),
    latencyRow(
      "RPC",
      readiness?.checks.stellarRpc.latencyMs,
      readinessObservedAt,
      readiness === undefined
        ? "RPC readiness is unavailable."
        : "RPC latency measurement is unavailable."
    ),
    latencyRow(
      "Worker",
      input.workerLatencyMs,
      input.workerLatencyMs === null || input.workerLatencyMs === undefined ? null : observedAt,
      "Worker latency is unavailable through the operator API."
    )
  ];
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
