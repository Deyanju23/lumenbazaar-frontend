"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { useTelemetry } from "@/hooks/useTelemetry";
import { loadRuntimeConfig } from "@/config/runtime";
import { loadTelemetryPreference } from "@/services/settings";
import { emitRouteTransition, startWebVitalsCollection } from "@/services/telemetry/route-metrics";

function createSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `session-${Math.random().toString(36).slice(2)}`;
}

/**
 * Emits coarse route transition timings and approved Web Vitals when telemetry
 * is enabled. Opt-out prevents collection and transmission entirely.
 */
export function RouteTelemetry() {
  const pathname = usePathname() ?? "/";
  const telemetry = useTelemetry();
  const config = loadRuntimeConfig();
  const sessionIdRef = useRef<string>(createSessionId());
  const startedAtRef = useRef<number | null>(null);
  const navigationTypeRef = useRef<"initial_load" | "client_navigation">("initial_load");
  const previousPathRef = useRef<string | null>(null);

  useEffect(() => {
    const currentPreference = loadTelemetryPreference();
    if (currentPreference === "disabled") {
      telemetry.disable();
      return;
    }
    if (!telemetry.isEnabled()) return;

    if (previousPathRef.current !== null && previousPathRef.current !== pathname) {
      navigationTypeRef.current = "client_navigation";
    }

    const now = typeof performance !== "undefined" ? performance.now() : 0;
    const startedAt = startedAtRef.current ?? now;
    emitRouteTransition(telemetry, {
      durationMs: now - startedAt,
      navigationType: navigationTypeRef.current,
      networkId: config.defaultNetwork,
      pathname,
      runtimeMode: config.environment,
      sessionId: sessionIdRef.current
    });

    startedAtRef.current = now;
    navigationTypeRef.current = "client_navigation";
    previousPathRef.current = pathname;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, telemetry]);

  useEffect(() => {
    if (!telemetry.isEnabled() || loadTelemetryPreference() === "disabled") {
      return;
    }

    const stop = startWebVitalsCollection({
      getPathname: () => window.location.pathname,
      networkId: config.defaultNetwork,
      runtimeMode: config.environment,
      sessionId: sessionIdRef.current,
      telemetry
    });

    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, telemetry]);

  return null;
}
