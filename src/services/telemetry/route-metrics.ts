import type { RuntimeEnvironment } from "@/config/runtime";
import type { TelemetryPreference } from "@/services/settings";
import type {
  CoarseRouteId,
  NavigationType,
  RuntimeModeTelemetry,
  TelemetryService,
  WebVitalMetric,
  WebVitalRating
} from "./types";

export const COARSE_ROUTE_IDS: readonly CoarseRouteId[] = [
  "home",
  "explore",
  "resources",
  "resource_detail",
  "seller",
  "payments",
  "receipts",
  "playground",
  "operators",
  "operator_health",
  "operator_conformance",
  "settings",
  "transactions",
  "docs",
  "unknown"
];

/** True only when the runtime flag allows telemetry and the user has not opted out. */
export function resolveTelemetryEnabled(
  featureEnabled: boolean,
  preference: TelemetryPreference | null
) {
  return featureEnabled && preference !== "disabled";
}

/**
 * Converts any pathname into a static, allowlisted route identifier. Dynamic
 * segments, query strings, and fragments are never included.
 */
export function coarseRouteId(pathname: string): CoarseRouteId {
  const path = (pathname.split(/[?#]/, 1)[0] ?? "/").trim();
  if (path === "" || path === "/") return "home";
  const segments = path.split("/").filter(Boolean);

  if (segments[0] === "explore") return "explore";
  if (segments[0] === "resources") return segments.length > 1 ? "resource_detail" : "resources";
  if (segments[0] === "seller") return "seller";
  if (segments[0] === "receipts") return "receipts";
  if (segments[0] === "playground") return "playground";
  if (segments[0] === "settings") return "settings";
  if (segments[0] === "transactions") return "transactions";
  if (segments[0] === "docs") return "docs";
  if (segments[0] === "operators") {
    if (segments[1] === "health") return "operator_health";
    if (segments[1] === "conformance") return "operator_conformance";
    return "operators";
  }
  return "unknown";
}

export function runtimeModeForTelemetry(mode: RuntimeEnvironment): RuntimeModeTelemetry {
  return mode;
}

export function rateWebVital(metric: WebVitalMetric, value: number): WebVitalRating {
  const thresholds: Record<WebVitalMetric, [number, number]> = {
    CLS: [0.1, 0.25],
    FCP: [1800, 3000],
    INP: [200, 500],
    LCP: [2500, 4000],
    TTFB: [800, 1800]
  };
  const [good, poor] = thresholds[metric];
  if (value <= good) return "good";
  if (value <= poor) return "needs-improvement";
  return "poor";
}

function clampDuration(durationMs: number) {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  return Math.min(300000, Math.round(durationMs));
}

export function emitRouteTransition(
  telemetry: TelemetryService,
  input: {
    durationMs: number;
    navigationType: NavigationType;
    pathname: string;
    runtimeMode: RuntimeEnvironment;
    sessionId: string;
    networkId: Parameters<TelemetryService["emit"]>[0]["context"]["networkId"];
  }
) {
  if (!telemetry.isEnabled()) return false;

  return telemetry.emit({
    context: { networkId: input.networkId, sessionId: input.sessionId },
    data: {
      duration_ms: clampDuration(input.durationMs),
      navigationType: input.navigationType,
      routeId: coarseRouteId(input.pathname),
      runtimeMode: runtimeModeForTelemetry(input.runtimeMode),
      type: "route_transition_timing"
    },
    eventType: "route_transition_timing"
  });
}

export function emitWebVital(
  telemetry: TelemetryService,
  input: {
    metric: WebVitalMetric;
    pathname: string;
    runtimeMode: RuntimeEnvironment;
    sessionId: string;
    value: number;
    networkId: Parameters<TelemetryService["emit"]>[0]["context"]["networkId"];
  }
) {
  if (!telemetry.isEnabled()) return false;
  const value = Number.isFinite(input.value) ? Math.max(0, Math.min(600000, input.value)) : 0;

  return telemetry.emit({
    context: { networkId: input.networkId, sessionId: input.sessionId },
    data: {
      metric: input.metric,
      rating: rateWebVital(input.metric, value),
      routeId: coarseRouteId(input.pathname),
      runtimeMode: runtimeModeForTelemetry(input.runtimeMode),
      type: "web_vital_reported",
      value
    },
    eventType: "web_vital_reported"
  });
}

type WebVitalsOptions = {
  getPathname: () => string;
  networkId: Parameters<TelemetryService["emit"]>[0]["context"]["networkId"];
  runtimeMode: RuntimeEnvironment;
  sessionId: string;
  telemetry: TelemetryService;
};

/**
 * Collects approved Web Vitals with PerformanceObserver. Returns a cleanup
 * function. Unsupported observer types fail closed without throwing.
 */
export function startWebVitalsCollection(options: WebVitalsOptions) {
  if (typeof window === "undefined" || typeof PerformanceObserver === "undefined") {
    return () => {};
  }

  const observers: PerformanceObserver[] = [];
  let clsValue = 0;
  let inpValue = 0;

  const report = (metric: WebVitalMetric, value: number) => {
    if (!options.telemetry.isEnabled()) return;
    emitWebVital(options.telemetry, {
      metric,
      networkId: options.networkId,
      pathname: options.getPathname(),
      runtimeMode: options.runtimeMode,
      sessionId: options.sessionId,
      value
    });
  };

  const observe = (types: string[], callback: (entry: PerformanceEntry) => void) => {
    for (const type of types) {
      try {
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) callback(entry);
        });
        observer.observe({ buffered: true, type });
        observers.push(observer);
        return;
      } catch {
        // The browser does not support this entry type; try the next alias.
      }
    }
  };

  observe(["largest-contentful-paint"], (entry) => report("LCP", entry.startTime));
  observe(["first-contentful-paint"], (entry) => report("FCP", entry.startTime));

  observe(["layout-shift"], (entry) => {
    const layoutShift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
    if (layoutShift.hadRecentInput) return;
    clsValue += layoutShift.value ?? 0;
    report("CLS", Number(clsValue.toFixed(4)));
  });

  observe(["event"], (entry) => {
    const duration = entry.duration;
    if (duration > inpValue) {
      inpValue = duration;
      report("INP", inpValue);
    }
  });

  try {
    const navigation = performance.getEntriesByType("navigation")[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (navigation && navigation.responseStart > 0) {
      report("TTFB", navigation.responseStart - navigation.startTime);
    }
  } catch {
    // Navigation timing unavailable; fail closed.
  }

  return () => {
    for (const observer of observers) observer.disconnect();
  };
}
