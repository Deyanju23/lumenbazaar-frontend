import { describe, expect, it, vi } from "vitest";

import { DefaultTelemetryService } from "./index";
import {
  coarseRouteId,
  emitRouteTransition,
  emitWebVital,
  rateWebVital,
  resolveTelemetryEnabled
} from "./route-metrics";
import type { TelemetryEvent } from "./types";

function makeService(enabled = true) {
  const sink = { send: vi.fn() };
  const service = new DefaultTelemetryService({
    consentStatus: enabled ? "enabled" : "disabled_by_consent",
    enabled,
    networkId: "stellar:testnet",
    sink
  });
  return { service, sink };
}

describe("route performance telemetry", () => {
  it("maps paths to coarse route ids without dynamic identifiers or queries", () => {
    expect(coarseRouteId("/")).toBe("home");
    expect(
      coarseRouteId(
        "/resources/resource_secret_123?wallet=GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"
      )
    ).toBe("resource_detail");
    expect(coarseRouteId("/seller/seller_private")).toBe("seller");
    expect(coarseRouteId("/operators/health")).toBe("operator_health");
    expect(coarseRouteId("/unknown/path/GABC")).toBe("unknown");
  });

  it("emits route transition timings with only coarse identifiers and runtime mode", () => {
    const { service, sink } = makeService();
    const emitted = emitRouteTransition(service, {
      durationMs: 123.4,
      navigationType: "client_navigation",
      networkId: "stellar:testnet",
      pathname: "/resources/resource_secret_123?token=abc",
      runtimeMode: "testnet",
      sessionId: "opaque-session"
    });

    expect(emitted).toBe(true);
    const event = sink.send.mock.calls[0]?.[0] as TelemetryEvent;
    expect(event.data).toEqual({
      duration_ms: 123,
      navigationType: "client_navigation",
      routeId: "resource_detail",
      runtimeMode: "testnet",
      type: "route_transition_timing"
    });
    const serialized = JSON.stringify(event.data);
    expect(serialized).not.toContain("resource_secret_123");
    expect(serialized).not.toContain("token");
  });

  it("emits web vitals with rating and escapes dynamic route content", () => {
    expect(rateWebVital("CLS", 0.02)).toBe("good");
    expect(rateWebVital("LCP", 3000)).toBe("needs-improvement");
    expect(rateWebVital("INP", 600)).toBe("poor");

    const { service, sink } = makeService();
    expect(
      emitWebVital(service, {
        metric: "CLS",
        networkId: "stellar:testnet",
        pathname: "/resources/resource_secret_123",
        runtimeMode: "demo",
        sessionId: "opaque-session",
        value: 0.05
      })
    ).toBe(true);

    const event = sink.send.mock.calls[0]?.[0] as TelemetryEvent;
    expect(event.data).toMatchObject({
      metric: "CLS",
      rating: "good",
      routeId: "resource_detail",
      runtimeMode: "demo",
      value: 0.05
    });
    expect(JSON.stringify(event.data)).not.toContain("resource_secret_123");
  });

  it("respects opt-out and transmits nothing when disabled", () => {
    expect(resolveTelemetryEnabled(true, "disabled")).toBe(false);
    expect(resolveTelemetryEnabled(false, "enabled")).toBe(false);
    expect(resolveTelemetryEnabled(true, null)).toBe(true);
    expect(resolveTelemetryEnabled(true, "enabled")).toBe(true);

    const { service, sink } = makeService(false);
    expect(
      emitRouteTransition(service, {
        durationMs: 10,
        navigationType: "initial_load",
        networkId: "stellar:testnet",
        pathname: "/explore",
        runtimeMode: "testnet",
        sessionId: "opaque-session"
      })
    ).toBe(false);
    expect(
      emitWebVital(service, {
        metric: "LCP",
        networkId: "stellar:testnet",
        pathname: "/explore",
        runtimeMode: "testnet",
        sessionId: "opaque-session",
        value: 1200
      })
    ).toBe(false);
    expect(sink.send).not.toHaveBeenCalled();
  });
});
